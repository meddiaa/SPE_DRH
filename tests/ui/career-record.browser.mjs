// Real browser + isolated MySQL verification. Requires TEST_DB_* credentials.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import mysql from "mysql2/promise";
import { openDatabase } from "../../server/db/mysql.mjs";
import { migrate } from "../../server/db/migrate.mjs";
import { createPortalServer } from "../../server/server.mjs";
import { createPersonnelProtection } from "../../server/lib/personnel-protection.mjs";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { algeriaToday } from "../../src/shared/career-dates.js";

const config = { host: process.env.TEST_DB_HOST || "127.0.0.1", port: Number(process.env.TEST_DB_PORT || 3306),
  user: process.env.TEST_DB_USER, password: process.env.TEST_DB_PASSWORD };
assert.ok(config.user && config.password !== undefined, "Dedicated test database credentials required");
const schema = `spe_drh_browser_test_${randomBytes(8).toString("hex")}`;
const profile = await mkdtemp(join(tmpdir(), "drh-career-browser-"));
let admin, pool, server, chrome, socket;
const exceptions = [], failedModules = [];
try {
  admin = await mysql.createConnection(config);
  await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  pool = await openDatabase({ ...config, database: schema, timezone: "Z", connectionLimit: 5 });
  await migrate(pool);
  server = await createPortalServer({ database: pool, seedDemo: true, logger() {},
    personnelProtection: createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") }) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-component-update",
      "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: "ignore", windowsHide: true });
  let debugPort, spawnError;
  chrome.on("error", error => { spawnError = error; });
  for (let attempt = 0; attempt < 100 && !debugPort; attempt += 1) {
    if (spawnError) throw spawnError;
    try { debugPort = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
    catch { await delay(100); }
  }
  assert.ok(debugPort, "Chrome debugger starts");
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  const pending = new Map(); let nextId = 0;
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    if (message.method === "Network.responseReceived" && message.params.response.status >= 400 &&
        /\/src\//u.test(message.params.response.url)) failedModules.push(message.params.response.url);
    const waiting = pending.get(message.id);
    if (waiting) { pending.delete(message.id); clearTimeout(waiting.timeout);
      message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result); }
  });
  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      pending.set(id, { resolve, reject, timeout }); socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
  }
  async function waitFor(expression, description) {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`Browser did not reach: ${description}; ${await evaluate('document.body.innerText.slice(-1500)')}`);
  }
  const click = async selector => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    if (await evaluate('!!document.querySelector("[data-action=action-confirm]")')) {
      await evaluate('document.querySelector("[data-action=action-confirm]").click()');
    }
  };
  const assertEmptyCareerFilters = async () => assert.deepEqual(await evaluate(`
    ["career-search", "career-name-filter", "career-code-filter", "career-status-filter"]
      .map(id => document.getElementById(id)?.value)
  `), ["", "", "", ""], "Record navigation and saving must not fill the register filters");
  const fillStep = (formId, data) => evaluate(`(() => {
    const form = document.querySelector(${JSON.stringify(formId)});
    const data = ${JSON.stringify(data)};
    for (const input of form.elements) if (input.name && !input.disabled && !input.readOnly && Object.hasOwn(data,input.name)) {
      input.value = data[input.name]; input.dispatchEvent(new Event('input',{bubbles:true})); input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  })()`);
  await send("Runtime.enable"); await send("Network.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await waitFor('!!document.querySelector("#login-form")', "login");
  assert.equal(await evaluate('document.documentElement.lang'), "ar");
  assert.equal(await evaluate('document.documentElement.dir'), "rtl");
  await click('[data-action="language"][data-lang="fr"]');
  await evaluate('document.querySelector("#username").value="admin"; document.querySelector("#password").value="admin"; document.querySelector("#login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
  await waitFor('!!document.querySelector("[data-page=careerReferences]")', "authenticated admin");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-open]")'), false,
    "reference manager is not available outside its admin page");
  await click('[data-page="careerReferences"]');
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-open]")'), true,
    "authorized admin can open reference management from the dedicated page");

  await click('[data-action="career-reference-open"]');
  await waitFor('!!document.querySelector(".career-reference-dialog")', "career reference manager");
  await waitFor('!!document.querySelector("#career-reference-effective-from")', "loaded reference editor");
  const background = selector => evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundColor`);
  assert.equal(await background('.career-reference-heading [data-action="career-reference-close"]'), "rgb(180, 35, 24)", "close icon is red");
  assert.equal(await background('#career-reference-form [data-action="career-reference-close"]'), "rgb(180, 35, 24)", "cancel is red");
  assert.equal(await background('[data-action="career-reference-review"]'), "rgb(33, 124, 61)", "reference review uses its success button style");
  const sharedColors = await evaluate(`(() => {
    const probe = document.createElement('div'); probe.hidden = true; document.body.append(probe);
    try {
      return ['cancel-confirm', 'cancel-catalog-confirm', 'confirm-reject', 'request-next'].map(action => {
        const button = document.createElement('button'); button.className = action === 'confirm-reject' ? 'button button--danger' : 'button button--primary';
        button.dataset.action = action; probe.append(button);
        const color = getComputedStyle(button).backgroundColor;
        button.disabled = true;
        return [color, getComputedStyle(button).backgroundColor];
      });
    } finally { probe.remove(); }
  })()`);
  assert.deepEqual(sharedColors, [
    ["rgb(180, 35, 24)", "rgb(252, 232, 230)"],
    ["rgb(180, 35, 24)", "rgb(252, 232, 230)"],
    ["rgb(180, 35, 24)", "rgb(252, 232, 230)"],
    ["rgb(11, 112, 217)", "rgb(229, 239, 248)"]
  ], "Cancellation stays red even when its action name contains confirm; disabled actions retain their color family");
  const effectiveMax = await evaluate('document.querySelector("#career-reference-effective-from").max');
  assert.equal(effectiveMax, algeriaToday(), "reference effective date is bounded by the Algiers current date");
  const reasonValue = "Verified against browser directive";
  await evaluate(`(() => {
    const source = document.querySelector("#career-reference-source"); source.value = "official-document";
    source.dispatchEvent(new Event("input", { bubbles: true })); source.dispatchEvent(new Event("change", { bubbles: true }));
    const reason = document.querySelector("#career-reference-reason"); reason.value = ${JSON.stringify(reasonValue)};
    reason.dispatchEvent(new Event("input", { bubbles: true }));
    const effective = document.querySelector("#career-reference-effective-from"); effective.value = effective.max;
    effective.dispatchEvent(new Event("input", { bubbles: true })); effective.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await click('[data-action="career-reference-table"][data-table="seniorPositionAllowanceTable"]');
  await evaluate('document.querySelector("#career-reference-row").value="2"; document.querySelector("#career-reference-row").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.deepEqual(await evaluate(`({
    source: document.querySelector("#career-reference-source").value,
    reason: document.querySelector("#career-reference-reason").value,
    effective: document.querySelector("#career-reference-effective-from").value,
    row: document.querySelector("#career-reference-row").value
  })`), { source: "official-document", reason: reasonValue, effective: effectiveMax, row: "2" },
  "metadata remains after switching tables and rows");
  await click('[data-action="career-reference-table"][data-table="gradeIndexTable"]');
  await evaluate('document.querySelector("#career-reference-row").value="2"; document.querySelector("#career-reference-row").dispatchEvent(new Event("change",{bubbles:true}))');
  assert.equal(await evaluate('document.querySelectorAll(".career-reference-values input").length'), 13,
    "the grade reference editor exposes its fixed 13 numeric steps");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-history]") || !!document.querySelector(".career-reference-versions")'), false,
    "reference version history has no UI");
  const localizedTitles = new Set();
  const setReferenceLanguage = async (lang, label) => {
    await click('.career-reference-heading [data-action="career-reference-close"]');
    await waitFor('!document.querySelector(".career-reference-dialog")', "reference manager closed for language change");
    await click(`[data-action="language"][data-lang="${lang}"]`);
    await waitFor(`document.documentElement.lang === ${JSON.stringify(lang)} && document.documentElement.dir === ${JSON.stringify(lang === "ar" ? "rtl" : "ltr")}`,
      `${lang} ${label} language and direction`);
    await click('[data-action="career-reference-open"]');
    await waitFor('!!document.querySelector("#career-reference-effective-from")', "reference editor after language change");
  };
  for (const lang of ["fr", "en", "ar"]) {
    await setReferenceLanguage(lang, "desktop");
    const title = await evaluate('document.querySelector("#career-reference-title").textContent.trim()');
    assert.ok(title.length > 0, `${lang} reference title is visible`);
    localizedTitles.add(title);
    assert.equal(await evaluate('document.documentElement.dir'), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true,
      `${lang} reference dialog has no desktop page overflow`);
  }
  assert.equal(localizedTitles.size, 3, "reference title changes with the selected language");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const lang of ["fr", "en", "ar"]) {
    await setReferenceLanguage(lang, "mobile");
    const layout = await evaluate(`(() => {
      const dialog = document.querySelector(".career-reference-dialog");
      const numericGrid = document.querySelector(".career-reference-values");
      const fields = [...numericGrid.querySelectorAll(":scope > .field")];
      return { width: dialog.getBoundingClientRect().width, viewport: window.innerWidth,
        pageWidth: document.documentElement.scrollWidth,
        media520: matchMedia("(max-width: 520px)").matches,
        gridTemplate: getComputedStyle(numericGrid).gridTemplateColumns,
        fieldColumnPositions: [...new Set(fields.map(field => Math.round(field.getBoundingClientRect().left)))],
        gridScrollWidth: numericGrid.scrollWidth, gridClientWidth: numericGrid.clientWidth };
    })()`);
    assert.ok(layout.width <= 390, `${lang} dialog fits a 390px viewport`);
    assert.ok(layout.pageWidth <= layout.viewport, `${lang} dialog has no mobile page overflow`);
    assert.equal(layout.fieldColumnPositions.length, 2,
      `${lang} 13-value editor uses two columns at viewport ${layout.viewport}px (media=${layout.media520}, template=${layout.gridTemplate})`);
    assert.ok(layout.gridScrollWidth <= layout.gridClientWidth, `${lang} numeric values fit the fieldset`);
  }
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await waitFor('!document.querySelector(".career-reference-dialog")', "reference manager closed with Escape");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await click('[data-action="language"][data-lang="fr"]');
  await click('[data-action="career-reference-open"]');
  await waitFor('!!document.querySelector(".career-reference-dialog")', "reference manager reopened");
  const initialReferences = await evaluate('fetch("/api/admin/career-references",{cache:"no-store"}).then(r=>r.json())');
  const originalAllowance = Number(initialReferences.active.data.seniorPositionAllowanceTable[0].allowance);
  const nextAllowance = originalAllowance + 5;
  await click('[data-action="career-reference-table"][data-table="seniorPositionAllowanceTable"]');
  await evaluate(`(() => {
    const input = document.querySelector('[data-reference-table="seniorPositionAllowanceTable"][data-reference-field="allowance"]');
    input.value = ${JSON.stringify(String(nextAllowance))}; input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await evaluate(`(() => {
    const reason = document.querySelector("#career-reference-reason"); reason.value = "Verified allowance from official directive";
    reason.dispatchEvent(new Event("input", { bubbles: true }));
    const effective = document.querySelector("#career-reference-effective-from"); effective.value = effective.max;
    effective.dispatchEvent(new Event("input", { bubbles: true }));
    const source = document.querySelector("#career-reference-source"); source.value = "official-document";
    source.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await evaluate('document.querySelector("#career-reference-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
  await waitFor('!!document.querySelector("[data-action=career-reference-confirm]")', "reference publication review");
  assert.equal(await background('[data-action="career-reference-confirm"]'), "rgb(33, 124, 61)", "publication confirmation is green");
  const reviewVersion = await evaluate('Number(document.querySelector(".career-reference-review .detail-item dd")?.textContent)');
  const beforeConfirm = await evaluate('fetch("/api/admin/career-references",{cache:"no-store"}).then(r=>r.json()).then(body=>body.active.version)');
  assert.equal(beforeConfirm, reviewVersion, "review does not publish before confirmation");
  assert.equal(await evaluate('!!document.querySelector(".career-reference-versions")'), false,
    "the review does not expose version history");
  await click('[data-action="career-reference-confirm"]');
  await waitFor(`document.querySelector(".career-reference-active h3")?.textContent.includes(${JSON.stringify(`v${reviewVersion + 1}`)}) && document.querySelector(".career-reference-dialog [role=status]")?.textContent.includes("active")`,
    "provisional reference publication");
  const publishedReferences = await evaluate('fetch("/api/admin/career-references",{cache:"no-store"}).then(r=>r.json())');
  assert.equal(publishedReferences.active.version, reviewVersion + 1);
  assert.equal(publishedReferences.active.status, "PROVISIONAL");
  assert.equal(publishedReferences.active.data.seniorPositionAllowanceTable[0].allowance, nextAllowance);
  await click('.career-reference-heading [data-action="career-reference-close"]');
  await waitFor('!document.querySelector(".career-reference-dialog")', "reference manager closed with close button");
  await click('[data-action="career-reference-open"]');
  await waitFor(`document.querySelector(".career-reference-dialog") && document.querySelector(".career-reference-active h3")?.textContent.includes(${JSON.stringify(`v${reviewVersion + 1}`)})`,
    "published references persisted after reopen");
  const reopened = await evaluate('fetch("/api/admin/career-references",{cache:"no-store"}).then(r=>r.json())');
  assert.equal(reopened.active.data.seniorPositionAllowanceTable[0].allowance, nextAllowance);
  await click('.career-reference-heading [data-action="career-reference-close"]');
  await waitFor('!document.querySelector(".career-reference-dialog")', "reference manager closed after persistence check");
  await click('[data-action="sign-out"]');
  await waitFor('!!document.querySelector("#login-form")', "admin signed out");
  await evaluate('document.querySelector("#username").value="rh@example.com"; document.querySelector("#password").value="rhrh"; document.querySelector("#login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
  await waitFor('!!document.querySelector("[data-action=toggle-career-menu]")', "authenticated RH");
  assert.equal(await evaluate('!!document.querySelector("[data-page=careerReferences]")'), false, "HR has no reference management navigation");
  await click('[data-action="toggle-career-menu"]');
  await click('[data-page="careerCivilStatus"]');
  await waitFor('!!document.querySelector("[data-action=career-new-record]")', "civil register");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-open]")'), false, "HR register has no reference management action");
  await evaluate('(() => { const button=document.createElement("button"); button.dataset.action="career-reference-open"; document.querySelector("#app").append(button); button.click(); button.remove(); })()');
  assert.equal(await evaluate('!!document.querySelector(".career-reference-dialog")'), false, "forged HR action cannot open the manager");
  await click('[data-action="career-new-record"]');
  await waitFor('!!document.querySelector("#civil-status-form")', "database-backed civil form references loaded");
  const civil = Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
    field.name === "nin" ? "000000000012340000" : field.name === "socialSecurityNumber" ? "75000000000001" :
    field.name === "phone" ? "0500000001" : field.options?.[0].value ?? (field.name.endsWith("Ar") ? "أمين" :
      field.name.endsWith("Latin") ? "Amine" : field.type === "date" ? "1975-01-01" : field.type === "number" ? "0" : "Synthetic browser example")]));
  await fillStep("#civil-status-form", civil);
  assert.equal(await evaluate('document.querySelector("#civil-status-birthDate").max'), algeriaToday(),
    "civil birth date max uses the Algiers current day");
  const futureBirthDate = await evaluate(`(() => { const date = new Date(document.querySelector("#civil-status-birthDate").max + "T00:00:00Z"); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0,10); })()`);
  civil.birthDate = futureBirthDate;
  await fillStep("#civil-status-form", civil);
  assert.equal(await evaluate('document.querySelector("[aria-current=step] .stepper__label").textContent'), "Naissance",
    "future birth date keeps the civil form on the birth step");
  assert.equal(await evaluate('document.querySelector("#civil-status-birthDate").getAttribute("aria-invalid")'), "true");
  assert.equal(await evaluate('document.querySelector("#civil-status-birthDate").value'), "",
    "a rejected date is cleared while valid birth data remains");
  assert.equal(await evaluate('document.querySelector("#civil-status-birthPlace").value'), civil.birthPlace);
  civil.birthPlace = "Birth captured on Back";
  await evaluate(`document.querySelector("#civil-status-birthPlace").value=${JSON.stringify(civil.birthPlace)}`);
  await click('[data-action="civil-status-back"]');
  await fillStep("#civil-status-form", civil);
  assert.equal(await evaluate('document.querySelector("#civil-status-birthPlace").value'), civil.birthPlace,
    "Back captures mounted changes even without input events");
  civil.birthDate = "1975-01-01";
  await fillStep("#civil-status-form", civil);
  for (let step = 2; step < 5; step += 1) await fillStep("#civil-status-form", civil);
  await click('[data-action="career-record-save"]');
  await waitFor('!!document.querySelector("[role=dialog]")', "save confirmation");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".modal-backdrop")).position'), "fixed");
  await click('[data-action="career-record-confirm-save"]');
  await waitFor('!!document.querySelector("[data-action=career-open]")', "saved civil register row");
  assert.ok((await evaluate('document.body.innerText')).includes("000001751234"));
  for (const value of [civil.nin, civil.socialSecurityNumber]) {
    assert.equal(await evaluate(`document.querySelector("#career-results").textContent.includes(${JSON.stringify(value)})`), true,
      "The authorized RH list must display the complete identifier");
  }
  await click('[data-action="career-open"]');
  await waitFor('!!document.querySelector("#civil-status-form") && document.querySelectorAll("[data-action=career-record-link]").length===6', "reopened civil form");
  await fillStep("#civil-status-form", {});
  assert.equal(await evaluate('document.querySelector("#civil-status-birthPlace").value'), civil.birthPlace,
    "the value captured on Back survives saving and reopening");
  await click('[data-action="page-return"]');
  await waitFor('!!document.querySelector("[data-action=career-new-record]")', "returned civil register");
  await assertEmptyCareerFilters();
  for (const page of ["careerInitialSituation", "careerCurrentSituation"]) {
    await click(`[data-page="${page}"]`);
    await waitFor('!!document.querySelector("[data-action=career-new-record]")', `${page} register`);
    await click('[data-action="career-new-record"]');
    await waitFor('!!document.querySelector("[data-action=career-record-choose-employee]")', "employee choice");
    await click('[data-action="career-record-choose-employee"]');
    await waitFor('!!document.querySelector("#administrative-status-form")', "linked administrative form");
    const draft = Object.fromEntries(administrativeStatusForms[page].fields.filter(field => !field.readonly).map(field =>
      [field.name, field.name === "seniorPositionLevel" ? "1" : field.options?.[0].value ??
        (field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic administrative example")]));
    const statusOptions = administrativeStatusForms[page].fields.find(field => field.name === "administrativeStatus").options;
    draft.administrativeStatus = statusOptions[2].value;
    const count = administrativeStatusForms[page].groups.length;
    const dateName = page === "careerInitialSituation" ? "recruitmentStartDate" : "statusEffectiveDate";
    const decisionName = page === "careerInitialSituation" ? "recruitmentDecisionNumber" : "statusDecisionNumber";
    await fillStep("#administrative-status-form", draft);
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${dateName}").max`), algeriaToday());
    draft[dateName] = futureBirthDate;
    await fillStep("#administrative-status-form", draft);
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${dateName}").value`), "",
      `${page} clears only the invalid future date`);
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${dateName}").getAttribute("aria-invalid")`), "true");
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${decisionName}").value`), draft[decisionName],
      `${page} retains valid sibling fields`);
    draft[decisionName] = `Captured decision for ${page}`;
    await evaluate(`document.querySelector("#administrative-status-${decisionName}").value=${JSON.stringify(draft[decisionName])}`);
    await click('[data-action="administrative-status-back"]');
    await fillStep("#administrative-status-form", {});
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${decisionName}").value`), draft[decisionName],
      `${page} Back captures eventless mounted changes`);
    draft[dateName] = "2020-01-01";
    for (let step = 1; step < count; step += 1) await fillStep("#administrative-status-form", draft);
    await click('[data-action="career-record-save"]');
    await click('[data-action="career-record-confirm-save"]');
    await waitFor('!!document.querySelector("[data-action=career-open]")', "saved administrative register row");
    await assertEmptyCareerFilters();
    await click('[data-action="career-open"]');
    await waitFor('!!document.querySelector("#administrative-status-form")', "reopened administrative form");
    await fillStep("#administrative-status-form", {});
    assert.equal(await evaluate('document.querySelector("#administrative-status-administrativeStatus").value'), draft.administrativeStatus,
      `${page} reopens with the saved non-default administrative status`);
    assert.equal(await evaluate(`document.querySelector("#administrative-status-${decisionName}").value`), draft[decisionName],
      `${page} persists the value captured on Back`);
    if (page === "careerInitialSituation") {
      draft.administrativeStatus = statusOptions[3].value;
      await evaluate(`(() => {
        const field = document.querySelector("#administrative-status-administrativeStatus");
        field.value = ${JSON.stringify(draft.administrativeStatus)};
        field.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      await fillStep("#administrative-status-form", {});
      await fillStep("#administrative-status-form", {});
      await click('[data-action="career-record-save"]');
      await evaluate('document.querySelector("#career-record-reason").value="Verified initial recruitment status correction"; document.querySelector("#career-record-reason").dispatchEvent(new Event("input",{bubbles:true}))');
      await click('[data-action="career-record-confirm-save"]');
      await waitFor('!!document.querySelector("[data-action=career-open]")', "corrected initial register");
      await assertEmptyCareerFilters();
      await click('[data-action="career-open"]');
      await waitFor('!!document.querySelector("#administrative-status-form")', "corrected initial form");
      await fillStep("#administrative-status-form", {});
      assert.equal(await evaluate('document.querySelector("#administrative-status-administrativeStatus").value'), draft.administrativeStatus,
        "initial administrative status correction survives closing and reopening");
    }
    await click('[data-action="page-return"]');
    await waitFor('!!document.querySelector("[data-action=career-open]")', "returned administrative register");
    await assertEmptyCareerFilters();
  }
  await click('[data-action="career-open"]');
  await waitFor('!!document.querySelector("#administrative-status-form") && document.querySelectorAll("[data-action=career-record-link]").length===6', "open saved linked form");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-open]") || !!document.querySelector(".career-reference-dialog")'), false,
    "reference management is unavailable while viewing an employee dossier");
  for (const lang of ["fr", "en", "ar"]) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    assert.ok(await evaluate('document.querySelectorAll("[data-action=career-record-link]").length===6'));
    assert.equal(await evaluate('!!document.querySelector("[data-action=career-record-history]")'), false);
    assert.equal(await evaluate('document.documentElement.dir'), lang === "ar" ? "rtl" : "ltr");
  }
  const edited = Object.fromEntries(administrativeStatusForms.careerCurrentSituation.fields.filter(field => !field.readonly).map(field =>
    [field.name, field.name === "seniorPositionLevel" ? "1" : field.name === "seniorPosition" ? "Corrected browser position" :
      field.options?.[0].value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic administrative example")]));
  for (let step = 0; step < 5; step += 1) await fillStep("#administrative-status-form", edited);
  await click('[data-action="administrative-status-edit"][data-step="1"]');
  assert.equal(await evaluate('!!document.querySelector("#career-action-confirmation-title")'), true);
  await click('[data-action="career-action-cancel"]');
  assert.equal(await evaluate('!!document.querySelector("[data-action=administrative-status-edit]")'), true, "Cancel keeps the review");
  await click('[data-action="administrative-status-edit"][data-step="1"]');
  await click('[data-action="career-action-confirm"]');
  for (let step = 0; step < 5; step += 1) await fillStep("#administrative-status-form", {});
  await click('[data-action="career-record-save"]');
  await click('[data-action="career-record-cancel-save"]');
  assert.equal(await evaluate('!!document.querySelector("[data-action=administrative-status-edit]")'), true, "Cancelling Save keeps the review");
  await click('[data-action="career-record-save"]');
  await waitFor('!!document.querySelector("#career-record-reason")', "audited correction reason");
  await evaluate('document.querySelector("#career-record-reason").value="Verified browser correction"; document.querySelector("#career-record-reason").dispatchEvent(new Event("input",{bubbles:true}))');
  await click('[data-action="career-record-confirm-save"]');
  await waitFor('!!document.querySelector("[data-action=career-open]")', "updated parent register");
  await click('[data-action="career-open"]');
  await waitFor('!!document.querySelector("#administrative-status-form")', "updated dossier");
  for (let step = 0; step < 3; step += 1) await fillStep("#administrative-status-form", {});
  assert.equal(await evaluate('document.querySelector("#administrative-status-seniorPosition").value'), edited.seniorPosition,
    "the audited correction is present after reopening the dossier");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-record-history]")'), false);
  await evaluate('document.querySelector("#administrative-status-seniorPosition").value="Unsaved browser edit"');
  await click('[data-action="administrative-status-close"]');
  assert.equal(await evaluate('!!document.querySelector("#career-action-confirmation-title")'), true, "Close captures un-fired DOM edits and requests confirmation");
  await click('[data-action="navigate"][data-page="careerCivilStatus"]');
  assert.equal(await evaluate('!!document.querySelector("#career-action-confirmation-title")'), true, "Background navigation is blocked");
  await click('[data-action="career-action-cancel"]');
  assert.equal(await evaluate('document.querySelector("#administrative-status-seniorPosition").value'), "Unsaved browser edit", "Cancel preserves captured edits");
  await evaluate(`{ const input=document.querySelector("#administrative-status-seniorPosition"); input.value=${JSON.stringify(edited.seniorPosition)}; input.dispatchEvent(new Event("input", {bubbles:true})); }`);
  for (let step = 0; step < 3; step += 1) await click('[data-action="administrative-status-back"]');
  assert.equal(await evaluate('!!document.querySelector("#administrative-status-form .button-row [data-action=career-print-request]")'), true,
    "Print appears alongside the first-step form navigation");
  await fillStep("#administrative-status-form", {});
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-print-request]")'), false, "Next hides Print");
  await click('[data-action="administrative-status-back"]');
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-print-request]")'), true, "Back restores Print on step one");
  // Exercise the authorized output flow without opening an interactive OS print dialog.
  // The resulting document is also rendered by Chrome's actual PDF print engine below.
  await evaluate(`(() => {
    const open = window.open.bind(window);
    window.open = (...args) => {
      const child = open(...args);
      const timer = setInterval(() => {
        if (!child || child.closed) { clearInterval(timer); return; }
        if (child.location.href.startsWith('blob:') && child.document.readyState === 'complete') {
          child.addEventListener('afterprint', event => event.stopImmediatePropagation(), {capture: true});
          child.print = () => { window.__printedDossier = {
            lang: child.document.documentElement.lang,
            dir: child.document.documentElement.dir,
            styled: getComputedStyle(child.document.body).maxWidth,
            font: getComputedStyle(child.document.body).fontFamily,
            text: child.document.body.innerText,
            isolated: child.opener === null
          }; };
          clearInterval(timer);
        }
      }, 1);
      return child;
    };
  })()`);
  for (const lang of ['fr', 'en', 'ar']) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    await click('[data-action="career-print-request"]');
    await waitFor('!!document.querySelector("#career-export-confirm-title")', 'print confirmation');
    await click('[data-action="career-export-cancel"]');
    assert.equal(await evaluate('!!window.__printedDossier'), false, 'Cancel emits no dossier');
    await click('[data-action="career-print-request"]');
    await click('[data-action="career-export-confirm"]');
    await waitFor('!!window.__printedDossier', 'styled authorized print document');
    const printed = await evaluate('window.__printedDossier');
    assert.equal(printed.lang, lang);
    assert.equal(printed.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.notEqual(printed.styled, 'none', 'Print CSS survives the inherited portal CSP');
    assert.equal(printed.isolated, true);
    assert.ok(printed.text.includes(edited.seniorPosition), 'Print reads the saved correction');
    if (lang === 'ar') assert.match(printed.font, /Noto Sans Arabic/u);
    const printTargets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const printTarget = printTargets.find(target => target.type === 'page' && target.url.startsWith('blob:'));
    assert.ok(printTarget, 'Browser opened an isolated print document');
    const printSocket = new WebSocket(printTarget.webSocketDebuggerUrl);
    await once(printSocket, 'open');
    try {
      const printedPdf = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('PDF print timeout')), 10000);
        printSocket.addEventListener('message', event => {
          const result = JSON.parse(event.data);
          if (result.id !== 1) return;
          clearTimeout(timeout);
          result.error ? reject(new Error(result.error.message)) : resolve(result.result);
        });
      });
      printSocket.send(JSON.stringify({ id: 1, method: 'Page.printToPDF', params: { preferCSSPageSize: true, printBackground: true } }));
      const pdf = Buffer.from((await printedPdf).data, 'base64');
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.ok(pdf.length > 5000, 'Chrome generated a populated printable dossier');
    } finally { printSocket.close(); }
    await evaluate('window.__printedDossier = null');
  }
  await click('[data-action="page-return"]');
  await waitFor('!!document.querySelector("[data-action=career-export-request]")', 'exportable register');
  const downloads = join(profile, 'downloads');
  await mkdir(downloads);
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await click('[data-action="career-export-request"]');
  await evaluate('document.querySelector(".confirm-dialog").dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true}))');
  assert.equal(await evaluate('!!document.querySelector("#career-export-confirm-title")'), false, 'Escape cancels output confirmation');
  assert.deepEqual(await readdir(downloads), []);
  await click('[data-action="career-export-request"]');
  await click('[data-action="career-export-confirm"]');
  let exported;
  for (let attempt = 0; attempt < 120 && !exported; attempt += 1) {
    exported = (await readdir(downloads)).find(file => file.endsWith('.xlsx'));
    if (!exported) await delay(50);
  }
  assert.ok(exported, 'Confirmed export downloads a real XLSX file');
  assert.equal((await readFile(join(downloads, exported))).readUInt32LE(), 0x04034b50);
  const [outputAudits] = await pool.query("SELECT entity_type FROM audit_logs WHERE entity_type IN ('CAREER_REGISTER_EXPORT','CAREER_DOSSIER_PRINT')");
  assert.equal(outputAudits.filter(row => row.entity_type === 'CAREER_DOSSIER_PRINT').length, 3);
  assert.equal(outputAudits.filter(row => row.entity_type === 'CAREER_REGISTER_EXPORT').length, 1);
  const [rows] = await pool.query("SELECT COUNT(*) AS count FROM employee_career_records");
  assert.equal(rows[0].count, 3);
  const [revisions] = await pool.query("SELECT COUNT(*) AS count FROM employee_career_record_revisions");
  assert.equal(revisions[0].count, 5);
  await click('[data-action="sign-out"]');
  await waitFor('!!document.querySelector("#login-form")', "signed out before employee access check");
  await evaluate('document.querySelector("#username").value="employee@example.com"; document.querySelector("#password").value="employee"; document.querySelector("#login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
  await waitFor('document.body.innerText.includes("My requests") || document.body.innerText.includes("Mes demandes") || document.body.innerText.includes("طلباتي")', "employee login");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-reference-open]") || !!document.querySelector(".career-reference-dialog")'), false,
    "employee users cannot see reference management");
  await evaluate('(() => { const button=document.createElement("button"); button.dataset.action="career-reference-open"; document.querySelector("#app").append(button); button.click(); button.remove(); })()');
  await delay(150);
  assert.equal(await evaluate('!!document.querySelector(".career-reference-dialog")'), false,
    "a forged manager action cannot open the dialog for an employee");
  assert.deepEqual(exceptions, []); assert.deepEqual(failedModules, []);
  console.log("Real browser: reference authorization, confirmed persistent career saves, date bounds, correction, no history UI, XLSX download, and styled FR/EN/AR dossiers rendered to PDF passed.");
} finally {
  socket?.close(); chrome?.kill();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (admin) { if (/^spe_drh_browser_test_[a-f0-9]{16}$/u.test(schema)) await admin.query(`DROP DATABASE \`${schema}\``); await admin.end(); }
  const taskPath = resolve(profile), childPath = relative(resolve(tmpdir()), taskPath);
  if (childPath && !isAbsolute(childPath) && childPath !== ".." && !childPath.startsWith(`..${sep}`))
    await rm(taskPath, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
}
