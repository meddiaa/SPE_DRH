// Real browser + isolated MySQL verification. Requires TEST_DB_* credentials.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
  }
  async function waitFor(expression, description) {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`Browser did not reach: ${description}; ${await evaluate('document.body.innerText.slice(-1500)')}`);
  }
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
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
  await evaluate('document.querySelector("#username").value="rh@example.com"; document.querySelector("#password").value="rhrh"; document.querySelector("#login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
  await waitFor('!!document.querySelector("[data-action=toggle-career-menu]")', "authenticated RH");
  await click('[data-action="toggle-career-menu"]');
  await click('[data-page="careerCivilStatus"]');
  await waitFor('!!document.querySelector("[data-action=career-new-record]")', "civil register");
  await click('[data-action="career-new-record"]');
  const civil = Object.fromEntries(civilStatusFields.filter(field => !field.readonly).map(field => [field.name,
    field.name === "nin" ? "000000000012340000" : field.name === "socialSecurityNumber" ? "75000000000001" :
    field.name === "phone" ? "0500000001" : field.options?.[0].value ?? (field.name.endsWith("Ar") ? "أمين" :
      field.name.endsWith("Latin") ? "Amine" : field.type === "date" ? "1975-01-01" : field.type === "number" ? "0" : "Synthetic browser example")]));
  for (let step = 0; step < 5; step += 1) await fillStep("#civil-status-form", civil);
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
    const count = administrativeStatusForms[page].groups.length;
    for (let step = 0; step < count; step += 1) await fillStep("#administrative-status-form", draft);
    await click('[data-action="career-record-save"]');
    await click('[data-action="career-record-confirm-save"]');
    await waitFor('!!document.querySelector("[data-action=career-open]")', "saved administrative register row");
  }
  await click('[data-action="career-open"]');
  await waitFor('!!document.querySelector("#administrative-status-form") && document.querySelectorAll("[data-action=career-record-link]").length===3', "open saved linked form");
  for (const lang of ["fr", "en", "ar"]) {
    await click(`[data-action="language"][data-lang="${lang}"]`);
    assert.ok(await evaluate('document.querySelectorAll("[data-action=career-record-link]").length===3'));
    assert.equal(await evaluate('!!document.querySelector("[data-action=career-record-history]")'), false);
    assert.equal(await evaluate('document.documentElement.dir'), lang === "ar" ? "rtl" : "ltr");
  }
  const edited = Object.fromEntries(administrativeStatusForms.careerCurrentSituation.fields.filter(field => !field.readonly).map(field =>
    [field.name, field.name === "seniorPositionLevel" ? "1" : field.name === "seniorPosition" ? "Corrected browser position" :
      field.options?.[0].value ?? (field.type === "date" ? "2020-01-01" : field.type === "number" ? "0" : "Synthetic administrative example")]));
  for (let step = 0; step < 5; step += 1) await fillStep("#administrative-status-form", edited);
  await click('[data-action="career-record-save"]');
  await waitFor('!!document.querySelector("#career-record-reason")', "audited correction reason");
  await evaluate('document.querySelector("#career-record-reason").value="Verified browser correction"; document.querySelector("#career-record-reason").dispatchEvent(new Event("input",{bubbles:true}))');
  await click('[data-action="career-record-confirm-save"]');
  await waitFor('!!document.querySelector("[data-action=career-open]")', "updated parent register");
  await click('[data-action="career-open"]');
  await waitFor('!!document.querySelector("#administrative-status-form")', "updated dossier");
  assert.equal(await evaluate('!!document.querySelector("[data-action=career-record-history]")'), false);
  const [rows] = await pool.query("SELECT COUNT(*) AS count FROM employee_career_records");
  assert.equal(rows[0].count, 3);
  const [revisions] = await pool.query("SELECT COUNT(*) AS count FROM employee_career_record_revisions");
  assert.equal(revisions[0].count, 4);
  assert.deepEqual(exceptions, []); assert.deepEqual(failedModules, []);
  console.log("Real browser: RH login, three linked saves, correction reason and retained database revisions, no history UI, parent registers, FR/EN/AR and module loading passed.");
} finally {
  socket?.close(); chrome?.kill();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (admin) { if (/^spe_drh_browser_test_[a-f0-9]{16}$/u.test(schema)) await admin.query(`DROP DATABASE \`${schema}\``); await admin.end(); }
  const taskPath = resolve(profile), childPath = relative(resolve(tmpdir()), taskPath);
  if (childPath && !isAbsolute(childPath) && childPath !== ".." && !childPath.startsWith(`..${sep}`))
    await rm(taskPath, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
}
