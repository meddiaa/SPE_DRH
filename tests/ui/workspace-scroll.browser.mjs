// Real layout and scroll regression checks with synthetic presentation data only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPresentationServer } from "../support/presentation-server.mjs";

const profile = await mkdtemp(join(tmpdir(), "drh-scroll-browser-"));
let server, chrome, socket;
try {
  server = await createPresentationServer();
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", windowsHide: true });
  let port, spawnError;
  chrome.on("error", error => { spawnError = error; });
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    if (spawnError) throw spawnError;
    try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
    catch { await delay(100); }
  }
  assert.ok(port, "Chrome starts");
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  let nextId = 0;
  const pending = new Map(), exceptions = [];
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id); clearTimeout(waiting.timer);
    message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolveCall, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
    pending.set(id, { resolve: resolveCall, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
  };
  const settle = () => evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  const click = async selector => { await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await settle(); };
  const verifyHeaderSides = async language => {
    const layout = await evaluate(`(() => {
      const flag=document.querySelector('.brand__flag').getBoundingClientRect();
      const logo=document.querySelector('.brand__logo').getBoundingClientRect();
      return {language:document.documentElement.lang,dir:document.documentElement.dir,
        flagLeft:flag.left,flagRight:flag.right,logoLeft:logo.left,logoRight:logo.right,
        flagTop:flag.top,flagBottom:flag.bottom,logoTop:logo.top,logoBottom:logo.bottom};
    })()`);
    assert.equal(layout.language, language);
    assert.equal(layout.dir, language === "ar" ? "rtl" : "ltr");
    assert.ok(language === "ar" ? layout.logoRight <= layout.flagLeft : layout.flagRight <= layout.logoLeft,
      `${language}: Arabic places logo left/flag right; Latin places flag left/logo right`);
    assert.ok(layout.flagBottom > layout.logoTop && layout.logoBottom > layout.flagTop,
      "flag and logo stay on the same header row");
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("DOM.enable"); await send("CSS.enable");
  const base = `http://127.0.0.1:${server.address().port}`;
  await send("Page.navigate", { url: `${base}/#hr/careerRankHistory` });
  const waitForLanguage = async language => {
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        if (await evaluate(`document.readyState === 'complete' && document.documentElement.lang === ${JSON.stringify(language)} && !!document.querySelector('[data-page="careerRankHistory"][aria-current="page"]')`)) return;
      } catch { /* A reload briefly replaces the execution context. */ }
      await delay(50);
    }
    assert.fail(`Career history loads in ${language}`);
  };
  await waitForLanguage("ar");
  for (const language of ["fr", "en", "ar"]) {
    await click(`[data-lang="${language}"]`);
    await evaluate("window.beforeLanguageReload = true");
    await send("Page.reload");
    for (let attempt = 0; attempt < 100; attempt++) {
      try { if (await evaluate("!window.beforeLanguageReload")) break; } catch {}
      await delay(50);
    }
    await waitForLanguage(language);
    assert.equal(await evaluate("document.documentElement.dir"), language === "ar" ? "rtl" : "ltr");
    assert.equal(await evaluate("localStorage.getItem('spe-drh.language')"), language);
  }
  for (const lang of ["ar", "fr", "en"]) {
    for (const role of ["employee", "hr", "admin"]) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: `${base}/?case=${lang}-${role}#${role}/dashboard` });
      let ready = false;
      for (let attempt = 0; attempt < 100 && !ready; attempt++) {
        ready = await evaluate(`document.readyState==='complete' && !!document.querySelector('#presentation-role option[value="${role}"]:checked')`);
        if (!ready) await delay(50);
      }
      assert.ok(ready, `presentation opens ${role}/${lang}`);
      await click(`[data-lang="${lang}"]`); await evaluate("document.fonts.ready"); await settle();
      await verifyHeaderSides(lang);
      await evaluate("document.querySelector('.brand__logo').decode()");
      assert.ok(await evaluate("document.querySelector('.brand__logo').src.endsWith('/assets/logo_Minist%C3%A8re%20des%20Hydrocarbures_fond%20blanc.png') && document.querySelector('.brand__logo').naturalWidth === 2098"), "updated ministry PNG loads");
      assert.ok(await evaluate("document.querySelector('.identity-band').getBoundingClientRect().height >= 136 && document.querySelector('.identity-band').getBoundingClientRect().height < 160"), "identity band is more compact without clipping its contents");
      const expectedFont = lang === "ar" ? "Noto Sans Arabic" : "Arial";
      assert.ok((await evaluate("getComputedStyle(document.body).fontFamily")).includes(expectedFont), "website uses readable language-appropriate typography");
      if (lang === "ar") assert.ok(await evaluate(`Array.from(document.fonts).some(font => font.family.replaceAll('"','') === ${JSON.stringify(expectedFont)} && font.status === 'loaded')`), "local Arabic font actually loads");
      assert.equal(await evaluate("Array.from(document.fonts).some(font=>font.family.includes('Monotype'))"), false, "Monotype Corsiva is not declared or loaded by the website");
      if (lang === "ar" && role === "employee") {
        const colors = await evaluate(`(() => {
          const fixture = document.createElement('div');
          fixture.innerHTML = '<button class="button button--danger" data-action="confirm-reject">Reject</button>' +
            '<button class="button button--danger" data-action="confirm-catalog-action">Retire</button>' +
            '<button class="button button--success" data-action="action-confirm">Confirm</button>' +
            '<button class="button button--primary" data-action="request-next">Next</button>' +
            '<button class="button button--success" data-action="career-export-request">Excel</button>' +
            '<button class="button button--print" data-action="career-print-request">Print</button>' +
            '<button class="button button--danger" data-action="action-cancel">Cancel</button>';
          document.body.append(fixture);
          const values = Array.from(fixture.querySelectorAll('button'), button => getComputedStyle(button).backgroundColor);
          fixture.remove();
          return values;
        })()`);
        assert.deepEqual(colors, ["rgb(180, 35, 24)", "rgb(180, 35, 24)", "rgb(33, 124, 61)",
          "rgb(11, 112, 217)", "rgb(33, 124, 61)", "rgb(111, 66, 166)", "rgb(180, 35, 24)"],
        "computed action colors keep destructive, confirmation, navigation, Excel, print and cancel semantics");
      }
      if (lang === "ar") {
        const { root } = await send("DOM.getDocument");
        for (const selector of [".brand__title", "main h1", ".sidebar .nav-link span"]) {
          const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
          assert.ok(nodeId, `${role}: Arabic text exists at ${selector}`);
          const { fonts } = await send("CSS.getPlatformFontsForNode", { nodeId });
          assert.ok(fonts.some(font => font.isCustomFont && /Noto Sans Arabic/iu.test(font.familyName) && font.glyphCount > 0),
            `${role}: Arabic glyphs at ${selector} must actually render in Noto Sans Arabic: ${JSON.stringify(fonts)}`);
        }
      }
      await evaluate("document.querySelector('.workspace-content').style.minHeight='2400px';window.scrollTo(0,550)"); await settle();
      const geometry = await evaluate(`(() => {
        const brand=document.querySelector('.identity-band').getBoundingClientRect();
        const controls=document.querySelector('.header-controls').getBoundingClientRect();
        const sidebar=document.querySelector('.sidebar').getBoundingClientRect();
        return {brandTop:brand.top,brandBottom:brand.bottom,toolbarBottom:controls.bottom,sidebarTop:sidebar.top,
          sidebarBottom:sidebar.bottom,sidebarLeft:sidebar.left,sidebarRight:sidebar.right,
          width:document.documentElement.clientWidth,height:innerHeight,pageWidth:document.documentElement.scrollWidth};
      })()`);
      assert.equal(geometry.brandTop, 0, `${role}/${lang}: ministry identity stays at the top`);
      assert.ok(geometry.toolbarBottom <= geometry.brandBottom, "account/language toolbar scrolls behind the identity");
      assert.ok(Math.abs(geometry.sidebarTop - geometry.brandBottom) <= 1, "sidebar stays immediately below identity");
      assert.ok(geometry.sidebarBottom <= geometry.height + 1, "sidebar fits the available viewport");
      assert.ok(geometry.pageWidth <= geometry.width, "no horizontal page overflow");
      assert.ok(lang === "ar" ? Math.abs(geometry.sidebarRight - geometry.width) <= 1 : geometry.sidebarLeft === 0,
        `sidebar follows reading direction: ${JSON.stringify(geometry)}`);
      if (role === "hr") {
        await click('.nav-link[data-action="toggle-career-menu"]');
        const menu = await evaluate(`(() => {
          const nav=document.querySelector('.sidebar__links');
          return {links:document.querySelectorAll('#career-submenu button').length,overflow:nav.scrollHeight-nav.clientHeight,
            back:!!document.querySelector('.nav-back'),unrelated:!!nav.querySelector('[data-page="employees"]'),scroll:scrollY};
        })()`);
        assert.equal(menu.links, 3); assert.ok(menu.back); assert.equal(menu.unrelated, false);
        assert.ok(menu.overflow <= 1, `${lang}: focused career menu fits without scrolling (${menu.overflow}px overflow)`);
        assert.ok(menu.scroll > 0, "expanding career menu does not reveal the dismissed toolbar");
        await click('.nav-back');
        assert.ok(await evaluate("!!document.querySelector('.sidebar [data-page=employees]')"), "main menu remains one click away");
        await click('.nav-link[data-action="toggle-career-progression-menu"]');
        const progression = await evaluate(`(() => {
          const nav=document.querySelector('.sidebar__links');
          const before=scrollY;
          nav.scrollTop=nav.scrollHeight;
          const last=document.querySelector('#career-progression-submenu button:last-child').getBoundingClientRect();
          return {links:document.querySelectorAll('#career-progression-submenu button').length,
            lastBottom:last.bottom,navBottom:nav.getBoundingClientRect().bottom,
            samePageScroll:scrollY===before,scroll:scrollY,
            overflow:document.documentElement.scrollWidth>innerWidth};
        })()`);
        assert.equal(progression.links, 3);
        assert.ok(progression.lastBottom <= progression.navBottom + 1, "last progression option remains reachable");
        assert.ok(progression.samePageScroll && progression.scroll > 0, "progression navigation scroll does not move page or reveal toolbar");
        assert.equal(progression.overflow, false);
        await click('.nav-back');
        await click('.nav-link[data-action="toggle-career-professional-menu"]');
        assert.equal(await evaluate("document.querySelectorAll('#career-professional-submenu button').length"), 5);
        assert.equal(await evaluate("!!document.querySelector('#career-progression-submenu')"), false);
        await click('.nav-back');

        await click('.nav-link[data-action="toggle-career-menu"]');
        await click('#career-submenu [data-page="careerCivilStatus"]');
        await click('[data-action="career-new-record"]');
        await evaluate(`(() => { const input=document.querySelector('#civil-status-form input:not([readonly]):not([type=hidden])');
          window.testField=input.name;input.value='Synthetic';input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
        await click('.nav-back');
        await click('.nav-link[data-action="toggle-career-menu"]');
        assert.equal(await evaluate("document.querySelector('#civil-status-form [name=\"'+window.testField+'\"]').value"), "Synthetic", "menu changes preserve unsaved fields");
      }
      if (role === "employee") {
        await evaluate(`document.querySelector('[data-lang="${lang}"]').focus()`); await settle();
        assert.equal(await evaluate("scrollY"), 0, "keyboard focus can reveal the hidden language/account toolbar");
      }
    }
  }
  // Short desktop viewports retain a reachable native navigation overflow.
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 540, deviceScaleFactor: 1, mobile: false }); await settle();
  await evaluate("document.querySelector('.sidebar__links').scrollTop=10000"); await settle();
  assert.ok(await evaluate(`(() => {
    const nav=document.querySelector('.sidebar__links');
    const buttons=Array.from(nav.querySelectorAll('button')).filter(button => button.getBoundingClientRect().height>0);
    return nav.scrollHeight<=nav.clientHeight+1 || (nav.scrollTop>0 && buttons.at(-1).getBoundingClientRect().bottom<=nav.getBoundingClientRect().bottom+1);
  })()`), "short-screen navigation either fits or scrolls to its last visible action");
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await evaluate("window.scrollTo(0,0)"); await settle();
    await click('[data-action="menu"]');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.sidebar')).position"), "static", "mobile menu stays in document flow");
    for (const language of ["ar", "fr", "en"]) {
      await click(`[data-lang="${language}"]`);
      await verifyHeaderSides(language);
    }
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), "mobile has no horizontal overflow");
    await evaluate("document.querySelector('.workspace-content').style.minHeight='2400px';window.scrollTo(0,500)"); await settle();
    assert.equal(await evaluate("document.querySelector('.identity-band').getBoundingClientRect().top"), 0, "mobile identity remains fixed");
  }
  assert.deepEqual(exceptions, []);
  console.log("Workspace scrolling passed: fixed identity, dismissible toolbar, EN/FR/AR, all roles, career menu, draft preservation, short screens and mobile.");
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
  if (server?.listening) await new Promise(resolveClose => server.close(resolveClose));
  const child = relative(resolve(tmpdir()), resolve(profile));
  if (child.startsWith("drh-scroll-browser-") && !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`)) {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
