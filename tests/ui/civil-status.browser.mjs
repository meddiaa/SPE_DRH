// Optional real-browser check: node tests/ui/civil-status.browser.mjs
// Uses Chrome and Node's built-in CDP/WebSocket support; no database is touched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPresentationServer } from "../support/presentation-server.mjs";

const chromePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const profile = await mkdtemp(join(tmpdir(), "drh-civil-browser-"));
const server = await createPresentationServer();
const progress = step => { if (process.env.BROWSER_TEST_DEBUG) console.log(step); };
let chrome;
let socket;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run",
    "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
  { stdio: process.env.BROWSER_TEST_DEBUG ? ["ignore", "ignore", "inherit"] : "ignore", windowsHide: true });
  let spawnError;
  chrome.on("error", error => { spawnError = error; });
  let debugPort;
  for (let attempt = 0; attempt < 100 && !debugPort; attempt += 1) {
    if (spawnError) throw spawnError;
    try { debugPort = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
    catch { await delay(100); }
  }
  assert.ok(debugPort, "Chrome must start its debugger");
  progress("Chrome debugger ready");
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  progress("CDP connected");
  let nextId = 0;
  const pending = new Map();
  const exceptions = [];
  const apiCalls = [];
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    progress(message.method || `CDP reply ${message.id}`);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    if (message.method === "Network.requestWillBeSent" && new URL(message.params.request.url).pathname.startsWith("/api/")) apiCalls.push(message.params.request.url);
    const waiting = pending.get(message.id);
    if (waiting) {
      pending.delete(message.id);
      clearTimeout(waiting.timeout);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
    }
  });
  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, "Browser expression must execute without errors");
    return result.result.value;
  }
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/#hr` });
  progress("Presentation opened");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate('!!document.querySelector("[data-action=toggle-career-menu]")')) break;
    await delay(50);
  }
  assert.equal(await evaluate('document.documentElement.lang'), "ar", "Presentation must initially open in Arabic");
  assert.equal(await evaluate('document.documentElement.dir'), "rtl");
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("[data-action=language]")).map(button => button.dataset.lang)'), ["ar", "fr", "en"]);
  for (const role of ["employee", "admin", "hr"]) {
    await evaluate(`document.querySelector("#presentation-role").value = "${role}"; document.querySelector("#presentation-role").dispatchEvent(new Event("change", { bubbles: true }))`);
    for (const lang of ["fr", "en", "ar"]) {
      await click(`[data-action="language"][data-lang="${lang}"]`);
      await evaluate('document.fonts.ready.then(() => true)');
      assert.equal(await evaluate('parseFloat(getComputedStyle(document.querySelector(".brand__title")).fontSize)'), 36);
      assert.equal(await evaluate('document.querySelector(".identity-band").getBoundingClientRect().height >= 136 && document.querySelector(".identity-band").getBoundingClientRect().height < 160'), true);
      assert.equal(await evaluate('document.querySelector(".brand__flag").getBoundingClientRect().width'), 108);
      await evaluate('document.querySelector(".brand__logo").decode()');
      assert.equal(await evaluate('document.querySelector(".brand__logo").naturalWidth > 0'), true, "The supplied ministry logo loads");
      assert.equal(await evaluate('document.querySelector(".brand__logo").getBoundingClientRect().width'), 108);
      assert.equal(await evaluate('(() => { const flag=document.querySelector(".brand__flag").getBoundingClientRect(); const logo=document.querySelector(".brand__logo").getBoundingClientRect(); return document.documentElement.dir === "rtl" ? logo.right < flag.left : flag.right < logo.left; })()'), true, "Logo and flag occupy opposite sides in each language");
      assert.equal(await evaluate('Math.abs((document.querySelector(".brand__copy").getBoundingClientRect().left + document.querySelector(".brand__copy").getBoundingClientRect().right) / 2 - document.documentElement.clientWidth / 2) < 2'), true,
        "The ministry title stays centered independently of language/account controls");
      assert.equal(await evaluate('getComputedStyle(document.body).fontFamily.includes("Noto Sans Arabic")'), lang === "ar");
      if (lang === "ar") {
        assert.equal(await evaluate('Array.from(document.fonts).some(font => font.family.replaceAll(\'"\',\'\') === "Noto Sans Arabic" && font.status === "loaded")'), true,
          "The supplied local Arabic font must load successfully");
      }
      for (const width of [390, 320]) {
        await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${role}/${lang} header and content must fit ${width}px`);
        assert.equal(await evaluate('parseFloat(getComputedStyle(document.querySelector(".brand__title")).fontSize)'), 24);
        assert.equal(await evaluate('document.querySelector(".brand__logo").getBoundingClientRect().width'), 68);
        assert.equal(await evaluate('(() => { const flag=document.querySelector(".brand__flag").getBoundingClientRect(); const logo=document.querySelector(".brand__logo").getBoundingClientRect(); const text=document.querySelector(".brand__copy").getBoundingClientRect(); return (document.documentElement.dir === "rtl" ? logo.right < flag.left : flag.right < logo.left) && text.top >= Math.max(flag.bottom,logo.bottom); })()'), true, "On phones, opposite images sit above readable identity text");
      }
      await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    }
  }
  await click('[data-action="language"][data-lang="fr"]');
  const headerScreenshot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1366, height: 260, scale: 1 } });
  await writeFile(join(tmpdir(), "drh-institutional-header-fr.png"), Buffer.from(headerScreenshot.data, "base64"));
  await click('[data-action="toggle-career-menu"]');
  progress("Submenu opened");
  assert.equal(await evaluate('document.querySelector("#career-submenu").hidden'), false);
  // Synthetic identifiers exist only in this isolated browser's presentation fixtures.
  await evaluate(`import("/src/presentation/career-registry.js").then(({ presentationPersonnel }) => {
    presentationPersonnel[0].nin = "000000000012345678";
    presentationPersonnel[0].socialSecurityNumber = "04000000000001";
    presentationPersonnel[0].recordVersion = 7;
  })`);
  await click('[data-page="careerCivilStatus"]');
  assert.equal(await evaluate('!!document.querySelector("#career-search-form")'), true);
  assert.equal(await evaluate('document.querySelectorAll("#career-results thead th").length'), 25, "Civil list includes exactly the 24 workbook columns plus the Open action");
  assert.equal(await evaluate('document.querySelector(".career-register-scroll").scrollWidth > document.querySelector(".career-register-scroll").clientWidth'), true);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".career-register-action")).position'), "sticky");
  for (const lang of ["fr", "en", "ar"]) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    await evaluate('document.fonts.ready.then(() => true)');
    for (const width of [1366, 1024, 768, 390, 320]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 640 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${lang} career register must fit ${width}px`);
      const fields = await evaluate(`Array.from(document.querySelectorAll('#career-search-form .filter-input')).map(field => {
        const rect = field.getBoundingClientRect(); return { height: rect.height, width: rect.width };
      })`);
      assert.equal(fields.length, 4);
      assert.equal(fields.every(field => field.height === 46 && Math.abs(field.width - fields[0].width) < 1), true,
        `${lang}/${width}px filter inputs and dropdown must have consistent dimensions`);
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".career-filters__fields")).gridTemplateColumns.split(" ").length'), width <= 640 ? 1 : width <= 1100 ? 2 : 4);
      if (width > 1100) {
        const controlRects = await evaluate(`{
          const controls = Array.from(document.querySelectorAll('#career-search-form .filter-input, .career-filters__actions button'));
          controls.map(control => { const rect = control.getBoundingClientRect(); return { top: rect.top, height: rect.height }; });
        }`);
        assert.equal(controlRects.every(rect => Math.abs(rect.top - controlRects[0].top) < 1 && rect.height === 46), true,
          `${lang} desktop filter fields and both buttons align in one row: ${JSON.stringify(controlRects)}`);
      }
      assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.career-filters__actions button')).map(button =>
        [getComputedStyle(button).backgroundColor, !!button.querySelector('svg'), button.type])`),
        [["rgb(11, 112, 217)", true, "submit"], ["rgb(255, 255, 255)", true, "button"]],
        "Apply and reset are distinguished by color, icons and explicit button behavior");
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".career-register-action")).position'), width < 640 ? "static" : "sticky");
      const identifiers = await evaluate(`Array.from(document.querySelectorAll("#career-results tbody tr:first-child td"))
        .filter(cell => cell.textContent.includes("000000000012345678") || cell.textContent.includes("04000000000001"))
        .map(cell => {
          const value = cell.querySelector("bdi");
          const range = document.createRange(); range.selectNodeContents(value);
          return { text: value.textContent, lines: range.getClientRects().length, fits: cell.scrollWidth <= cell.clientWidth };
        })`);
      assert.equal(identifiers.length, 2);
      for (const identifier of identifiers) {
        assert.equal(identifier.lines, 1, `${lang}/${width}px NIN and NSS must remain on one line`);
        assert.equal(identifier.fits, true, `${lang}/${width}px identifiers must fit their cells`);
      }
      assert.equal(await evaluate('/v7|Enregistré|Saved|محفوظ/u.test(document.querySelector(".career-register-action").textContent)'), false);
      assert.equal(await evaluate(`Array.from(document.querySelectorAll(".career-register-action")).every(cell =>
        cell.childElementCount === 1 && cell.firstElementChild.matches("button[data-action=career-open]") &&
        cell.textContent.trim() === cell.firstElementChild.textContent.trim())`), true,
      "The action column displays only the Open button");
      assert.deepEqual(await evaluate(`{
        const style = getComputedStyle(document.querySelector(".career-register-action button"));
        [style.color, style.backgroundColor];
      }`), ["rgb(23, 106, 52)", "rgb(239, 248, 241)"], "Open buttons use the shared green record style");
    }
  }
  await evaluate(`const field = document.querySelector('#career-name-filter'); field.value = 'Nadia';
    field.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#career-search-form').requestSubmit();`);
  assert.equal(await evaluate('document.querySelectorAll("#career-results tbody tr").length'), 1, "Apply filters narrows the list");
  await click('[data-action="career-reset-filters"]');
  assert.equal(await evaluate('document.querySelectorAll("#career-results tbody tr").length'), 3, "Reset filters restores the list");
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#career-search-form .filter-input")).every(field => field.value === "")'), true,
    "Reset clears all inputs and the dropdown");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await click('[data-action="language"][data-lang="ar"]');
  const registerScreenshot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  await writeFile(join(tmpdir(), "drh-career-register-arabic.png"), Buffer.from(registerScreenshot.data, "base64"));
  await click('[data-action="language"][data-lang="fr"]');
  assert.equal(await evaluate('location.hash'), "#hr/careerCivilStatus");
  await evaluate('document.documentElement.dataset.beforeRefresh = "yes"');
  await send("Page.reload");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate('!document.documentElement.dataset.beforeRefresh && !!document.querySelector("#career-search-form")')) break;
    await delay(50);
  }
  assert.equal(await evaluate('!!document.querySelector("#career-search-form")'), true, "Refresh keeps the selected career register");
  assert.equal(await evaluate('document.querySelector("#presentation-role").value'), "hr");
  assert.equal(await evaluate('!!document.querySelector("#civil-status-form")'), false, "Refresh does not restore personal drafts");
  await click('[data-action="language"][data-lang="fr"]');
  assert.equal(await evaluate('!!document.querySelector("#civil-status-form")'), false);
  await click('[data-action="career-new-record"]');
  progress("Civil form opened");
  // Render the shared linked-record component with synthetic metadata only.
  for (const lang of ["fr", "en", "ar"]) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    await evaluate(`import("/src/features/hr/career-record-components.js").then(({ careerRecordLinks }) => {
      const probe = document.createElement("div"); probe.id = "career-links-layout-probe";
      probe.innerHTML = careerRecordLinks({ lang: ${JSON.stringify(lang)}, page: "careerCivilStatus",
        careerSelectedEmployeeId: 9001, careerRecords: { civil: { version: 1 }, initial: { version: 1 }, current: null } });
      const form = document.querySelector("#civil-status-form"); form.before(probe);
    })`);
    await evaluate('document.fonts.ready.then(() => true)');
    for (const width of [1366, 768, 390, 320]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 640 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${lang} linked sections fit ${width}px`);
      assert.equal(await evaluate('getComputedStyle(document.querySelector(".career-record-links")).display'), "grid");
      assert.equal(await evaluate('Array.from(document.querySelectorAll(".career-record-link__title")).every(title => title.scrollWidth <= title.clientWidth)'), true,
        "Full section titles fit without clipping");
      assert.deepEqual(await evaluate(`{
        const active = document.querySelector('.career-record-link[aria-current="page"]');
        const style = getComputedStyle(active);
        [active.disabled, style.opacity, style.backgroundColor, style.borderRadius, style.borderBottomWidth,
          style.borderBottomColor, !!active.querySelector(".career-record-link__current")];
      }`), [true, "1", "rgb(220, 252, 231)", "0px", "3px", "rgb(22, 101, 52)", true],
      "The current reference has a distinct green marker inside the framed linked-record panel");
      assert.deepEqual(await evaluate(`{
        const reference = document.querySelector('.career-record-link:not([aria-current="page"])');
        const title = getComputedStyle(reference.querySelector('.career-record-link__title'));
        const style = getComputedStyle(reference);
        [title.color, title.fontSize, title.fontWeight, title.textDecorationLine,
          innerWidth > 680 ? style.borderInlineStartWidth : style.borderTopWidth];
      }`), ["rgb(21, 128, 61)", "16px", "700", "underline", "1px"],
      "Linked references have readable green titles and separators in desktop and mobile layouts");
    }
    await evaluate('document.querySelector("#career-links-layout-probe").remove()');
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await click('[data-action="language"][data-lang="fr"]');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".stepper.stepper--career")).gridTemplateColumns.split(" ").length'), 5, "Desktop progress must show five columns");
  assert.equal(await evaluate('document.querySelectorAll("#civil-status-form [required]").length'), 5);
  await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
  assert.equal(await evaluate('!!document.querySelector(".form-error")'), true);
  await evaluate(`for (const field of document.querySelectorAll("#civil-status-form [required]")) {
    field.value = field.name === "nin" ? "000000000091230000" : field.name.endsWith("Ar") ? "أمين" : field.tagName === "SELECT" ? field.options[1].value : field.type === "date" ? "1990-01-01" : field.type === "number" ? "0" : "Synthetic example";
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }`);
  for (const lang of ["fr", "en", "ar"]) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    await evaluate(`for (const [name, value] of [["firstNameAr", "Wrong script"], ["firstNameLatin", "أمين"], ["nin", "00000000009123000A"]]) {
      const field = document.querySelector("#civil-status-" + name);
      field.value = value; field.dispatchEvent(new Event("input", { bubbles: true }));
    }`);
    await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
    assert.equal(await evaluate('document.querySelectorAll("#civil-status-form [aria-invalid=true]").length'), 3,
      "Wrong-script names and a nonnumeric NIN must identify each invalid field");
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#civil-status-form [aria-invalid=true]")).map(field => field.value)'), ["", "", ""],
      "Only the invalid fields are cleared");
    assert.equal(await evaluate('document.querySelector("#civil-status-familyNameLatin").value'), "Synthetic example",
      "The valid name remains populated");
    assert.notEqual(await evaluate('getComputedStyle(document.querySelector("#civil-status-nin")).boxShadow'), "none",
      "A rejected field has a visible error outline");
    assert.equal(await evaluate('!!document.querySelector("#civil-status-firstNameAr")'), true, "Invalid identity must block Next");
    const message = { fr: "Vérifiez ce champ.", en: "Please verify this field.", ar: "يرجى التحقق من هذا الحقل." }[lang];
    assert.equal(await evaluate(`document.querySelector("#civil-status-nin-error").textContent`), message);
    await evaluate(`for (const [name, value] of [["firstNameAr", "أمين"], ["firstNameLatin", "Synthetic example"], ["nin", "000000000091230000"]]) {
      const field = document.querySelector("#civil-status-" + name); field.focus();
      field.value = value; field.dispatchEvent(new Event("input", { bubbles: true }));
      if (document.activeElement !== field) throw new Error("Correcting a field must preserve focus");
    }`);
    assert.equal(await evaluate('document.querySelectorAll("#civil-status-form [aria-invalid=true]").length'), 0);
    assert.equal(await evaluate('document.querySelector("#civil-status-nin-error").hidden'), true, "Corrected fields clear their messages immediately");
  }
  await click('[data-action="language"][data-lang="en"]');
  assert.equal(await evaluate('document.querySelector("#civil-status-firstNameAr").value'), "أمين");
  await evaluate('document.querySelector("#civil-status-form .section-title").scrollIntoView({ block: "start" })');
  await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
  assert.equal(await evaluate('!!document.querySelector("#civil-status-birthDate")'), true);
  const nextStepViewport = await evaluate(`({ top: document.querySelector("#civil-status-form .section-title").getBoundingClientRect().top,
    scrollY, scrollHeight: document.documentElement.scrollHeight, height: innerHeight })`);
  assert.ok(nextStepViewport.top >= 0 && nextStepViewport.top < nextStepViewport.height - 160 &&
    (nextStepViewport.top <= 48 || nextStepViewport.scrollY + nextStepViewport.height >= nextStepViewport.scrollHeight - 1),
    `Next places the new step heading in view instead of scrolling above the form: ${JSON.stringify(nextStepViewport)}`);
  assert.equal(await evaluate('document.querySelector("#civil-status-birthWilaya").options.length'), 70);
  assert.equal(await evaluate('document.querySelector("#civil-status-birthDaira").disabled'), true);
  assert.equal(await evaluate('document.querySelector("#civil-status-birthCommune").disabled'), true);
  assert.equal(await evaluate('!!document.querySelector("#civil-status-birthActNumber-calculation")'), false, "NIN extraction details must not be shown");
  await click('[data-action="civil-status-back"]');
  assert.equal(await evaluate('document.querySelector("#civil-status-firstNameAr").value'), "أمين");
  await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
  for (const [groupIndex, count] of [6, 6, 3, 3].entries()) {
    assert.equal(await evaluate('document.querySelectorAll("#civil-status-form [required]").length'), count);
    await evaluate(`for (const field of document.querySelectorAll("#civil-status-form [required]")) {
      field.value = field.name.endsWith("Ar") ? "أمين" : field.name === "socialSecurityNumber" ? "90000000000001" : field.name === "phone" ? "0500000001" : field.tagName === "SELECT" ? field.options[1].value : field.type === "date" ? "1990-01-01" : field.type === "number" ? "0" : "Synthetic example";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }`);
    if (groupIndex === 0) {
      for (const lang of ["fr", "en", "ar"]) {
        await click(`[data-action="language"][data-lang="${lang}"]`);
        await evaluate(`{
          const choose = (name, value) => {
            const field = document.querySelector("#civil-status-" + name); field.focus();
            field.value = value; field.dispatchEvent(new Event("input", { bubbles: true }));
            if (document.activeElement !== field) throw new Error("Dependent choices must preserve focus");
          };
          choose("birthWilaya", "وهران");
          choose("birthWilaya", "الجزائر");
          if (document.querySelector("#civil-status-birthDaira").value !== "" || !document.querySelector("#civil-status-birthCommune").disabled)
            throw new Error("Changing wilaya must clear and disable descendants");
          choose("birthDaira", "الرويبة");
          const communes = document.querySelector("#civil-status-birthCommune");
          if (communes.disabled || !Array.from(communes.options).some(option => option.value === "عين طاية"))
            throw new Error("Rouiba must contain Ain Taya in the 2026 reference");
          choose("birthCommune", "عين طاية");
          choose("birthDaira", "الشراقة");
          if (communes.value !== "") throw new Error("Changing district must clear commune");
          choose("birthCommune", "الحمامات");
        }`);
      }
      assert.equal(await evaluate('document.querySelector("#civil-status-birthCommune").value'), "الحمامات");
    }
    if (groupIndex === 2) {
      for (const lang of ["fr", "en", "ar"]) {
        await click(`[data-action="language"][data-lang="${lang}"]`);
        await evaluate(`{
          const marital = document.querySelector("#civil-status-maritalStatus");
          const children = document.querySelector("#civil-status-childrenCount");
          const mark = document.querySelector('label[for="civil-status-childrenCount"] .required-mark');
          marital.value = "متزوج"; marital.dispatchEvent(new Event("input", { bubbles: true }));
          if (children.disabled || !children.required || mark.hidden) throw new Error("Married must enable children");
          children.value = "3"; children.dispatchEvent(new Event("input", { bubbles: true }));
          for (const single of ["أعزب", "عزباء"]) {
            marital.focus(); marital.value = single; marital.dispatchEvent(new Event("input", { bubbles: true }));
            if (!children.disabled || children.required || children.value !== "0" || !mark.hidden)
              throw new Error("Single must disable children, clear to zero, and remove requirement");
            if (document.activeElement !== marital) throw new Error("Marital change must preserve focus");
          }
        }`);
      }
    }
    if (groupIndex === 3) {
      for (const lang of ["fr", "en", "ar"]) {
        await click(`[data-action="language"][data-lang="${lang}"]`);
        await evaluate(`{ const field = document.querySelector("#civil-status-socialSecurityNumber");
          field.value = "75000000000001"; field.dispatchEvent(new Event("input", { bubbles: true })); }`);
        await evaluate(`{ const field = document.querySelector("#civil-status-phone");
          field.value = "0400000001"; field.dispatchEvent(new Event("input", { bubbles: true })); }`);
        await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
        assert.equal(await evaluate('document.querySelector("#civil-status-socialSecurityNumber").getAttribute("aria-invalid")'), "true",
          "An incorrect birth-year prefix must block review");
        assert.equal(await evaluate('!!document.querySelector("[data-action=civil-status-edit]")'), false);
        assert.equal(await evaluate('document.querySelector("#civil-status-phone").getAttribute("aria-invalid")'), "true", "An incorrect phone prefix must block review");
        await evaluate(`{ const field = document.querySelector("#civil-status-socialSecurityNumber");
          field.value = "90000000000001"; field.dispatchEvent(new Event("input", { bubbles: true })); }`);
        await evaluate(`{ const field = document.querySelector("#civil-status-phone");
          field.value = "0600000001"; field.dispatchEvent(new Event("input", { bubbles: true })); }`);
        assert.equal(await evaluate('document.querySelector("#civil-status-phone-error").hidden'), true);
      }
    }
    await evaluate('document.querySelector("#civil-status-form").requestSubmit()');
  }
  assert.equal(await evaluate('!!document.querySelector("[data-action=civil-status-edit]")'), true);
  assert.equal(await evaluate('document.querySelectorAll(".detail-grid .detail-item").length'), 25);
  assert.equal(await evaluate('document.querySelector("main").textContent.includes("000004909123")'), true, "New code preview uses NIN digits 11–14 and the synthetic six/two/four digit rule");
  assert.equal(await evaluate('Array.from(document.querySelectorAll(".civil-status-group--review .section-title")).every(title => getComputedStyle(title).color === "rgb(21, 128, 61)")'), true, "All review section headings use HR green");
  await click('[data-action="civil-status-edit"]');
  assert.equal(await evaluate('document.activeElement.dataset.action'), "career-action-confirm");
  assert.deepEqual(await evaluate(`['career-action-confirm', 'career-action-cancel'].map(action =>
    getComputedStyle(document.querySelector('[data-action="' + action + '"]')).backgroundColor)`),
    ["rgb(33, 124, 61)", "rgb(180, 35, 24)"], "Edit confirmation is green and Cancel is red");
  await click('[data-action="career-action-cancel"]');
  assert.equal(await evaluate('!!document.querySelector("[data-action=civil-status-edit]")'), true, "Cancel keeps the complete review");
  await click('[data-action="civil-status-edit"]');
  await click('[data-action="career-action-confirm"]');
  await click('[data-action="language"][data-lang="ar"]');
  progress("Review and language checks complete");
  assert.equal(await evaluate('document.documentElement.dir'), "rtl");
  assert.equal(await evaluate('document.querySelector("#workspace-sidebar").getBoundingClientRect().right > document.querySelector("main").getBoundingClientRect().right'), true);
  const screenshot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  const screenshotPath = join(tmpdir(), "drh-civil-status-arabic.png");
  await writeFile(screenshotPath, Buffer.from(screenshot.data, "base64"));
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "Mobile form must not overflow horizontally");
  const preservedNin = await evaluate('document.querySelector("#civil-status-nin").value');
  await click('[data-action="civil-status-close"]');
  assert.equal(await evaluate('!!document.querySelector("#career-action-confirmation-title")'), true, "Closing a changed draft requires confirmation");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  assert.equal(await evaluate('document.querySelector("#civil-status-nin").value'), preservedNin, "Escape preserves entered data");
  await click('[data-action="civil-status-close"]');
  await click('[data-action="career-action-confirm"]');
  await click('[data-action="menu"]');
  await click('[data-page="careerCivilStatus"]');
  await click('[data-action="career-new-record"]');
  assert.equal(await evaluate('document.querySelector("#civil-status-firstNameAr").value'), "", "Closing clears the draft");
  await click('[data-action="civil-status-close"]');
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate('!!document.querySelector("#career-search-form")'), true, "HR opens the career registry first");
  const administrativeCases = [
    { page: "careerInitialSituation", steps: 3, firstRequired: 0, totalFields: 22 },
    { page: "careerCurrentSituation", steps: 5, firstRequired: 0, totalFields: 39 }
  ];
  for (const [caseIndex, formCase] of administrativeCases.entries()) {
    if (caseIndex === 1) {
      await click('[data-action="career-open"][data-employee-id="9001"]');
      assert.equal(await evaluate('!!document.querySelector("[data-action=career-back]")'), true, "The selected employee dossier must open");
    }
    await click(`[data-page="${formCase.page}"]`);
    assert.equal(await evaluate('!!document.querySelector("#career-search-form")'), true);
    assert.equal(await evaluate('document.querySelectorAll("#career-results thead th").length'), caseIndex === 0 ? 24 : 42,
      "Initial/current lists match their own 23/41-column workbook schemas");
    await click('[data-action="career-new-record"]');
    assert.equal(await evaluate('document.querySelectorAll("#administrative-status-form [required]").length'), formCase.firstRequired,
      "Linked identity fields cannot require manual re-entry");
    assert.equal(await evaluate('Array.from(document.querySelectorAll("#administrative-status-form input")).every(field => field.readOnly)'), true,
      "The identity step is read-only");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".stepper.stepper--career")).gridTemplateColumns.split(" ").length'), formCase.steps,
      "Administrative progress columns must match the workbook group count");
    if (caseIndex === 1) {
      assert.equal(await evaluate('document.querySelector("#administrative-status-internalCode").value'), "", "New forms never reuse a different employee's identifier");
      await evaluate(`const code = document.querySelector("#administrative-status-internalCode"); code.value = "FORGED-CODE"; code.dispatchEvent(new Event("input", { bubbles: true }));`);
    }
    await evaluate('document.querySelector("#administrative-status-form").requestSubmit()');
    assert.equal(await evaluate('document.querySelectorAll("#administrative-status-form [required]").length > 0'), true,
      "Confirming linked identity advances to the editable group");
    await evaluate('document.querySelector("#administrative-status-form").requestSubmit()');
    assert.equal(await evaluate('!!document.querySelector(".form-error")'), true, "The active group must validate before advancing");
    await click('[data-action="administrative-status-back"]');
    if (caseIndex === 1) {
      assert.equal(await evaluate('document.querySelector("#administrative-status-internalCode").value'), "", "A readonly code cannot be changed by input events");
    }
    for (let step = 1; step <= formCase.steps; step += 1) {
      const required = await evaluate('document.querySelectorAll("#administrative-status-form [required]").length');
      if (step === 1) assert.equal(required, formCase.firstRequired);
      await evaluate(`for (const field of document.querySelectorAll("#administrative-status-form [required]")) {
        field.value = field.name === "seniorPositionLevel" ? "3" : field.tagName === "SELECT" ? field.options[1].value : field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic example";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }`);
      if (caseIndex === 1 && step === 3) {
        assert.equal(await evaluate('document.querySelector("#administrative-status-gradeCategory").value'), "16", "Changing the grade updates the readonly category immediately");
        assert.equal(await evaluate('document.querySelector("#administrative-status-gradeIndex").value'), "913", "Changing the step updates the readonly index immediately");
      }
      if (caseIndex === 1 && step === 4) {
        assert.equal(await evaluate('document.querySelector("#administrative-status-indexAllowance").value'), "135", "Changing the level updates the readonly allowance immediately");
      }
      if (step === formCase.steps) {
        const categoryField = caseIndex === 0 ? "category" : "seniorFunctionCategory";
        const readCategory = `document.querySelector("#administrative-status-${categoryField}").value`;
        const readIndex = 'document.querySelector("#administrative-status-seniorFunctionIndex").value';
        assert.equal(await evaluate(readCategory), "أ/1", "RH selects a category from the index scale");
        assert.equal(await evaluate(readIndex), "3552");
        assert.equal(await evaluate('document.querySelector("#administrative-status-seniorFunction").type'), "text");
        await evaluate(`{ const fn = document.querySelector("#administrative-status-seniorFunction");
          fn.value = "وظيفة عليا جديدة"; fn.dispatchEvent(new Event("input", { bubbles: true }));
          const category = document.querySelector("#administrative-status-${categoryField}");
          category.value = "ه/1"; category.dispatchEvent(new Event("change", { bubbles: true }));
          const seniority = document.querySelector("#administrative-status-seniorFunctionSeniority");
          seniority.value = seniority.options[2].value; seniority.dispatchEvent(new Event("input", { bubbles: true })); }`);
        assert.equal(await evaluate(readCategory), "ه/1");
        assert.equal(await evaluate(readIndex), "5272", "Changing category and seniority recalculates the index");
        await evaluate(`{ const category = document.querySelector("#administrative-status-${categoryField}");
          category.value = "ج/2"; category.dispatchEvent(new Event("change", { bubbles: true })); }`);
        assert.equal(await evaluate(readIndex), "4694");
        await evaluate(`{ const category = document.querySelector("#administrative-status-${categoryField}");
          category.value = ""; category.dispatchEvent(new Event("change", { bubbles: true })); }`);
        assert.equal(await evaluate(readIndex), "", "Clearing category clears a stale index");
        assert.equal(await evaluate('document.querySelector("#administrative-status-seniorFunction").value'), "وظيفة عليا جديدة");
        await evaluate(`{ const category = document.querySelector("#administrative-status-${categoryField}");
          category.value = "ج/2"; category.dispatchEvent(new Event("change", { bubbles: true })); }`);
      }
      await evaluate('document.querySelector("#administrative-status-form").requestSubmit()');
      if (step === 1 && formCase.steps > 1) {
        await click('[data-action="administrative-status-back"]');
        assert.equal(await evaluate('Array.from(document.querySelectorAll("#administrative-status-form [required]")).every(field => field.value !== "")'), true,
          "Back retains the completed identity draft");
        await evaluate('document.querySelector("#administrative-status-form").requestSubmit()');
      }
    }
    assert.equal(await evaluate('!!document.querySelector("[data-action=administrative-status-edit][data-step]")'), true);
    assert.equal(await evaluate('document.querySelectorAll(".detail-grid .detail-item").length'), formCase.totalFields,
      "Review includes every workbook field group");
    assert.equal(await evaluate('Array.from(document.querySelectorAll(".civil-status-group--review .section-title")).every(title => getComputedStyle(title).color === "rgb(21, 128, 61)")'), true);
    await click('[data-action="administrative-status-edit"][data-step="1"]');
    await click('[data-action="career-action-confirm"]');
    assert.equal(await evaluate('Array.from(document.querySelectorAll("#administrative-status-form [required]")).every(field => field.value !== "")'), true,
      "Review can return to a selected step with the draft intact");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "Administrative forms must fit mobile width");
    await click('[data-action="administrative-status-close"]');
    await click('[data-action="career-action-confirm"]');
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  await evaluate('const switcher = document.querySelector("#presentation-role"); switcher.value = "employee"; switcher.dispatchEvent(new Event("change", { bubbles: true }))');
  assert.equal(await evaluate('!!document.querySelector("#administrative-status-form")'), false);
  await evaluate('document.querySelector("#presentation-role").value = "hr"; document.querySelector("#presentation-role").dispatchEvent(new Event("change", { bubbles: true }))');
  await click('[data-action="toggle-career-menu"]');
  await click('[data-page="careerCurrentSituation"]');
  await click('[data-action="career-new-record"]');
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#administrative-status-form [required]")).every(field => field.value === "")'), true, "Role switches erase administrative drafts");
  await click('[data-action="administrative-status-close"]');
  for (const [page, prefix] of [["careerCivilStatus", "civil-status"], ["careerInitialSituation", "administrative-status"], ["careerCurrentSituation", "administrative-status"]]) {
    await click(`[data-page="${page}"]`);
    await click('[data-action="career-new-record"]');
    assert.equal(await evaluate('!!document.querySelector("[data-action=career-toggle-inspection], [data-action=career-inspect-step], .career-inspection-notice")'), false, "Inspection mode has been removed");
    await evaluate(`document.querySelector("#${prefix}-form").requestSubmit()`);
    if (prefix === "administrative-status") await evaluate('document.querySelector("#administrative-status-form").requestSubmit()');
    assert.equal(await evaluate('!!document.querySelector(".form-error")'), true, "Incomplete ordinary steps cannot bypass validation");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "Standard progress fits mobile width");
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await click(`[data-action="${prefix}-close"]`);
  }
  assert.deepEqual(exceptions, []);
  assert.deepEqual(apiCalls, [], "The presentation form must not send personal drafts to an API");
  console.log(`Browser check passed: civil field validation and generic errors in FR/EN/AR, five civil steps and three/five administrative steps, full review/edit, RTL/mobile, draft cleanup, no API writes. Screenshot: ${screenshotPath}`);
} finally {
  socket?.close();
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, "exit");
    chrome.kill();
    await exited;
  }
  if (server.listening) await new Promise(resolve => server.close(resolve));
  // Only the unique temporary Chrome profile created above is removed.
  const childPath = relative(resolve(tmpdir()), resolve(profile));
  assert.ok(childPath && !isAbsolute(childPath) && !childPath.startsWith(`..${sep}`) &&
    childPath !== ".." && childPath.startsWith("drh-civil-browser-"), "Cleanup must stay inside the temporary directory");
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
