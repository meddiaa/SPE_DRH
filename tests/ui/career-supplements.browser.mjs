import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Called only by the disposable-MySQL test with a synthetic civil employee.
export async function verifyCareerSupplementsBrowser({ base, employeeId }) {
  const profile = await mkdtemp(join(tmpdir(), "drh-supplements-browser-"));
  let chrome, socket;
  try {
    chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--remote-debugging-port=0",
        `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
    let port, launchError;
    chrome.on("error", error => { launchError = error; });
    for (let i = 0; i < 100 && !port; i++) {
      if (launchError) throw launchError;
      try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
      catch { await delay(100); }
    }
    assert.ok(port, "Chrome starts");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
    await once(socket, "open");
    let id = 0;
    const pending = new Map(), exceptions = [], moduleFailures = [];
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      if (message.method === "Network.responseReceived" && message.params.response.status >= 400 &&
          /\/src\/.+\.js/u.test(message.params.response.url)) moduleFailures.push(message.params.response.url);
      const call = pending.get(message.id); if (!call) return;
      pending.delete(message.id); clearTimeout(call.timer);
      message.error ? call.reject(new Error(message.error.message)) : call.resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolveCall, reject) => {
      const callId = ++id;
      const timer = setTimeout(() => { pending.delete(callId); reject(new Error(`Browser timeout: ${method}`)); }, 10000);
      pending.set(callId, { resolve: resolveCall, reject, timer });
      socket.send(JSON.stringify({ id: callId, method, params }));
    });
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
    };
    const waitFor = async expression => {
      for (let i = 0; i < 160; i++) { if (await evaluate(expression)) return; await delay(50); }
      assert.fail(`Browser condition: ${expression}`);
    };
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base });
    await waitFor("!!document.querySelector('#login-form')");
    await click('[data-lang="en"]');
    await evaluate("document.querySelector('#username').value='rh@example.com';document.querySelector('#password').value='rhrh';document.querySelector('#login-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-action=toggle-career-professional-menu]')");
    await click('[data-action="toggle-career-menu"]');
    assert.equal(await evaluate("document.querySelectorAll('#career-submenu [data-action=navigate]').length"), 3);
    await click('.nav-back');
    await click('[data-action="toggle-career-professional-menu"]');
    await waitFor("!!document.querySelector('[data-action=navigate][data-page=careerQualification]')");
    const cases = [
      ["careerQualification", "qualification"], ["careerTraining", "training"],
      ["careerSpecialCases", "special-case"], ["careerTermination", "termination"]
    ];
    for (const [page, kind] of cases) {
      if (await evaluate("!!document.querySelector('.nav-back')")) await click('.nav-back');
      await click('[data-action="toggle-career-professional-menu"]');
      await click(`[data-action="navigate"][data-page="${page}"]`);
      await waitFor(`!!document.querySelector('[data-action="career-supplement-choose"][data-employee-id="${employeeId}"]:not(:disabled)')`);
      await click(`[data-action="career-supplement-choose"][data-employee-id="${employeeId}"]`);
      await waitFor("!!document.querySelector('[data-action=career-supplement-new]:not(:disabled)')");
      await click('[data-action="career-supplement-new"]');
      await waitFor("!!document.querySelector('#career-supplement-form')");
      await evaluate(`(() => {
        const form=document.querySelector('#career-supplement-form');
        for (const control of form.querySelectorAll('input[name],select[name],textarea[name]')) {
          if(control.readOnly || control.disabled || control.type==='hidden') continue;
          if(control.tagName==='SELECT') control.value=[...control.options].find(o=>o.value)?.value || '';
          else if(control.type==='date') control.value='2015-02-03';
          else control.value=${JSON.stringify(`Browser ${kind} synthetic`)};
          control.dispatchEvent(new Event('input',{bubbles:true}));
          control.dispatchEvent(new Event('change',{bubbles:true}));
        }
        form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      })()`);
      await waitFor("!!document.querySelector('[data-action=career-supplement-confirm]')");
      await click('[data-action="career-supplement-confirm"]');
      await waitFor("!document.querySelector('.career-supplement-dialog') && !!document.querySelector('[data-action=career-supplement-view]')");
      await click('[data-action="career-supplement-view"]');
      await waitFor("!!document.querySelector('.career-supplement-dialog')");
      await click('[data-action="career-supplement-edit"]');
      await waitFor("!!document.querySelector('[data-action=career-supplement-action-confirm]')");
      await click('[data-action="career-supplement-action-confirm"]');
      await waitFor("!!document.querySelector('#career-supplement-form [name=correctionReason]')");
      await evaluate("(()=>{const reason=document.querySelector('#career-supplement-form [name=correctionReason]'); reason.value='Browser correction verified';reason.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#career-supplement-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));})()");
      await click('[data-action="career-supplement-confirm"]');
      await waitFor("!document.querySelector('.career-supplement-dialog') && !!document.querySelector('[data-action=career-supplement-view]')");
      await click('[data-action="page-return"]');
      await waitFor("!!document.querySelector('#career-supplement-search')");
    }
    if (await evaluate("!!document.querySelector('.nav-back')")) await click('.nav-back');
    await click('[data-action="toggle-career-professional-menu"]');
    await click('[data-action="navigate"][data-page="careerTerminationReasons"]');
    await waitFor("document.querySelector('main').textContent.includes('Resignation')");
    assert.equal(await evaluate("!!document.querySelector('[data-action=career-supplement-new]')"), false);
    for (const lang of ["fr", "ar", "en"]) {
      await click(`[data-lang="${lang}"]`);
      assert.equal(await evaluate("document.documentElement.dir"), lang === "ar" ? "rtl" : "ltr");
      await evaluate("document.querySelector('.brand__logo').decode()");
      assert.ok(await evaluate(`(() => {const flag=document.querySelector('.brand__flag').getBoundingClientRect(),logo=document.querySelector('.brand__logo').getBoundingClientRect();return ${lang === "ar" ? "logo.right < flag.left" : "flag.right < logo.left"};})()`));
    }
    await send("Page.reload");
    await waitFor("document.documentElement.lang==='en' && !!document.querySelector('[data-page=careerTerminationReasons][aria-current=page]')");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
    assert.deepEqual(exceptions, []); assert.deepEqual(moduleFailures, []);
  } finally {
    socket?.close();
    if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
    if (dirname(resolve(profile)) === resolve(tmpdir()) && profile.includes("drh-supplements-browser-")) {
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
}
