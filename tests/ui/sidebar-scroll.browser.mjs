import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPresentationServer } from "../support/presentation-server.mjs";

const profile = await mkdtemp(join(tmpdir(), "drh-sidebar-browser-"));
let server, chrome, socket;
try {
  server = await createPresentationServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking",
      "--disable-component-update", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: "ignore", windowsHide: true });
  let debugPort, spawnError;
  chrome.on("error", error => { spawnError = error; });
  for (let attempt = 0; attempt < 100 && !debugPort; attempt++) {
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
    const message = JSON.parse(event.data), waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id); clearTimeout(waiting.timeout);
    message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolveCall, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
    pending.set(id, { resolve: resolveCall, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 720, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate('!!document.querySelector("#presentation-role")')) break;
    await delay(50);
  }
  await evaluate("document.fonts.ready");
  const settle = () => evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  for (const role of ["hr", "employee", "admin"]) for (const lang of ["ar", "fr", "en"]) {
    await evaluate(`(() => {
      const control = document.querySelector("#presentation-role"); control.value = ${JSON.stringify(role)};
      control.dispatchEvent(new Event("change", {bubbles:true}));
      document.querySelector('[data-action="language"][data-lang="${lang}"]').click();
      const career = document.querySelector('[data-action="toggle-career-menu"]');
      if (career?.getAttribute("aria-expanded") === "false") career.click();
      const spacer = document.createElement("div"); spacer.style.height = "1800px";
      document.querySelector("#main").prepend(spacer);
      window.scrollTo(0, 900);
    })()`);
    await settle();
    assert.equal(await evaluate('document.querySelector("header").getBoundingClientRect().bottom <= 0'), true);
    const middle = await evaluate('document.querySelector(".sidebar").getBoundingClientRect().top');
    assert.ok(Math.abs(middle) <= 1, `${role}/${lang}: sidebar stays at the viewport top`);
    await evaluate("window.scrollTo(0, document.documentElement.scrollHeight)");
    await settle();
    const end = await evaluate('document.querySelector(".sidebar").getBoundingClientRect().top');
    assert.ok(Math.abs(end) <= 1, `${role}/${lang}: sidebar must stay pinned at page end (top=${end})`);
    assert.equal(await evaluate('document.querySelector("#main").contains(document.querySelector(".footer"))'), true,
      "The footer belongs to the content so it cannot push the sidebar out of view");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
    const edge = await evaluate('(() => { const r=document.querySelector(".sidebar").getBoundingClientRect(); return {left:r.left,right:r.right,width:document.documentElement.clientWidth}; })()');
    assert.ok(Math.abs(lang === "ar" ? edge.width - edge.right : edge.left) <= 1, "Sidebar follows the language's screen edge");
    await evaluate('(() => { const sidebar=document.querySelector(".sidebar"); sidebar.scrollTop=sidebar.scrollHeight; })()');
    await settle();
    assert.equal(await evaluate('(() => { const s=document.querySelector(".sidebar").getBoundingClientRect(); const links=document.querySelectorAll(".sidebar .nav-link"); const last=links[links.length-1].getBoundingClientRect(); return last.bottom<=s.bottom+1 && last.top>=s.top; })()'), true,
      "The last navigation link remains reachable on a short screen");
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.querySelector("[data-action=menu]").click()');
  await settle();
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".sidebar")).position'), "static");
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
  console.log("Sidebar browser checks passed: header scroll, pinned navigation through page end, RTL, all roles, short-screen reachability and mobile menu.");
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
  if (server?.listening) await new Promise(resolveClose => server.close(resolveClose));
  const relativeProfile = relative(resolve(tmpdir()), resolve(profile));
  if (!relativeProfile.startsWith(`..${sep}`) && relativeProfile !== ".." && !isAbsolute(relativeProfile) && relativeProfile.startsWith("drh-sidebar-browser-")) {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
