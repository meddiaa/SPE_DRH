import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Invoked only with a disposable server and its synthetic employee account.
export async function verifyRequestPaginationBrowser({ base, revokeSessions }) {
  const profile = await mkdtemp(join(tmpdir(), "drh-request-paging-"));
  let chrome, socket;
  try {
    chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
      { windowsHide: true, stdio: "ignore" });
    let port, launchError;
    chrome.on("error", error => { launchError = error; });
    for (let i = 0; i < 100 && !port; i++) {
      if (launchError) throw launchError;
      try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); } catch { await delay(100); }
    }
    assert.ok(port, "Chrome starts");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
    await once(socket, "open");
    let id = 0;
    const pending = new Map(), exceptions = [];
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      const call = pending.get(message.id); if (!call) return;
      pending.delete(message.id); clearTimeout(call.timer);
      message.error ? call.reject(new Error(message.error.message)) : call.resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolveCall, reject) => {
      const callId = ++id;
      const timer = setTimeout(() => { pending.delete(callId); reject(new Error(`Browser timeout: ${method}`)); }, 10000);
      pending.set(callId, { resolve: resolveCall, reject, timer }); socket.send(JSON.stringify({ id: callId, method, params }));
    });
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
    };
    const waitFor = async expression => {
      for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await delay(50); }
      assert.fail(`Browser condition: ${expression}`);
    };
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.navigate", { url: base });
    await waitFor("!!document.querySelector('#login-form')");
    await click('[data-lang="en"]');
    await evaluate("document.querySelector('#username').value='employee@example.com';document.querySelector('#password').value='employee';document.querySelector('#login-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-action=navigate][data-page=myRequests]')");
    await click('[data-action=navigate][data-page=myRequests]');
    await waitFor(`!!document.querySelector('[data-action=request-page][data-kind=document][data-page="2"]:not(:disabled)')`);
    await click('[data-action=request-page][data-kind=document][data-page="2"]');
    await waitFor(`!!document.querySelector('[data-action=request-page][data-kind=document][data-page="3"]:not(:disabled)')`);
    const before = await evaluate("document.querySelector('[data-action=open-request]').dataset.id");
    await click('[data-action=open-request]');
    await waitFor("!!document.querySelector('[data-action=my-requests]')");
    await click('[data-action=my-requests]');
    await waitFor(`!!document.querySelector('[data-action=request-page][data-kind=document][data-page="3"]:not(:disabled)')`);
    assert.equal(await evaluate("document.querySelector('[data-action=open-request]').dataset.id"), before, "Back restores the same page");
    await click('[data-action=navigate][data-page=myLeaves]');
    await waitFor(`!!document.querySelector('[data-action=request-page][data-kind=leave][data-page="2"]:not(:disabled)')`);
    await click('[data-action=request-page][data-kind=leave][data-page="2"]');
    await waitFor(`!!document.querySelector('[data-action=request-page][data-kind=leave][data-page="3"]:not(:disabled)')`);
    await click('[data-lang="ar"]');
    assert.equal(await evaluate("document.documentElement.dir"), "rtl");
    await revokeSessions();
    await click('[data-action=navigate][data-page=myRequests]');
    await waitFor("!!document.querySelector('#login-form')");
    assert.equal(await evaluate("document.querySelectorAll('[data-action=open-request]').length"), 0, "expired sessions clear private rows");
    assert.equal(await evaluate("document.documentElement.lang"), "ar");
    assert.deepEqual(exceptions, []);
  } finally {
    socket?.close();
    if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
    if (dirname(resolve(profile)) === resolve(tmpdir()) && profile.includes("drh-request-paging-")) {
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
}
