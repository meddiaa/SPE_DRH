// Print pagination regression using synthetic records only; no database credentials.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { renderCareerDossierHtml } from "../../server/lib/career-print.mjs";
import { createStaticHandler } from "../../server/static.mjs";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const profile = await mkdtemp(join(tmpdir(), "drh-print-browser-"));
const dataFor = fields => Object.fromEntries(fields.map(field => [field.name,
  field.options?.[0]?.value ?? (field.type === "date" ? "2000-01-01" :
    field.name === "nin" ? "000000000000000001" : field.name === "socialSecurityNumber" ? "75000000000001" :
      field.name === "internalCode" ? "000001750001" :
      field.direction === "rtl" ? "أمين سعيد" : field.type === "number" || field.readonly ? "12" : `Saved ${field.name}`)]));
const records = {
  civil: { version: 1, data: dataFor(civilStatusFields) },
  initial: { version: 1, data: dataFor(administrativeStatusForms.careerInitialSituation.fields) },
  current: { version: 1, data: dataFor(administrativeStatusForms.careerCurrentSituation.fields) }
};
const employee = { firstName: "Synthetic", lastName: "Employee", employeeNumber: "000001750001", internalCode: "000001750001" };
let server, chrome, socket;

function pdfStats(buffer) {
  const source = buffer.toString("latin1");
  const objects = new Map([...source.matchAll(/(\d+) 0 obj\s*([\s\S]*?)\s*endobj/gu)].map(match => [match[1], match[2]]));
  const pages = [...objects.values()].filter(object => /\/Type\s*\/Page\b/u.test(object));
  const contents = /\/Contents\s+(\d+) 0 R/u.exec(pages[0])?.[1];
  assert.ok(contents, "PDF first page has a content stream");
  const stream = objects.get(contents);
  const start = /stream\r?\n/u.exec(stream);
  const length = Number(/\/Length\s+(\d+)/u.exec(stream)?.[1]);
  assert.ok(start && length);
  let bytes = Buffer.from(stream.slice(start.index + start[0].length, start.index + start[0].length + length), "latin1");
  if (/\/FlateDecode/u.test(stream)) bytes = inflateSync(bytes);
  return { pages: pages.length, firstPageTextRuns: (bytes.toString("latin1").match(/\bTj\b|\bTJ\b/gu) || []).length };
}

try {
  const serveStatic = createStaticHandler(root, async () => null);
  server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/test-dossier") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      response.end(renderCareerDossierHtml({ employee, records, lang: url.searchParams.get("lang"),
        stylesheetHref: "/src/features/hr/career-print.css" }));
    } else void serveStatic(request, response, url.pathname);
  });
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
  assert.ok(debugPort);
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data), waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id); clearTimeout(waiting.timeout);
    message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolveCall, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
    pending.set(id, { resolve: resolveCall, reject, timeout }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
  };
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { media: "print" });
  const expectedFields = civilStatusFields.length + administrativeStatusForms.careerInitialSituation.fields.length +
    administrativeStatusForms.careerCurrentSituation.fields.length;
  for (const lang of ["en", "fr", "ar"]) {
    await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/test-dossier?lang=${lang}` });
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
      ready = await evaluate(`document.documentElement.lang === '${lang}' && document.readyState === 'complete' && !!document.querySelector('.field-row')`);
      if (!ready) await delay(50);
    }
    assert.ok(ready);
    await evaluate("document.fonts.ready");
    assert.equal(await evaluate("document.querySelectorAll('.field-row').length"), expectedFields, "Every saved field remains present");
    const pdf = await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
    const stats = pdfStats(Buffer.from(pdf.data, "base64"));
    console.log(`${lang}: ${stats.pages} pages, ${stats.firstPageTextRuns} first-page text runs`);
    assert.ok(stats.firstPageTextRuns > 200, "The first printed page must contain dossier fields, not just the cover header");
    assert.ok(stats.pages <= 4, "The full synthetic dossier should fit within four A4 pages without a cover-only sheet");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.field-row')).breakInside"), "avoid");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('h3')).breakAfter"), "avoid");
  }
  console.log("Career print pagination passed in EN/FR/AR: populated first page, compact output and all saved fields retained.");
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
  if (server?.listening) await new Promise(resolveClose => server.close(resolveClose));
  const child = relative(resolve(tmpdir()), resolve(profile));
  if (child.startsWith("drh-print-browser-") && !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`))
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
