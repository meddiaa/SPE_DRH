import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function withBrowser(callback) {
  const profile = await mkdtemp(join(tmpdir(), "drh-admin-browser-"));
  let chrome, socket;
  try {
    chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
      { stdio: "ignore", windowsHide: true });
    let port, launchError;
    chrome.on("error", error => { launchError = error; });
    for (let attempt = 0; attempt < 100 && !port; attempt++) {
      if (launchError) throw launchError;
      try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); } catch { await delay(100); }
    }
    assert.ok(port, "Chrome starts");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl); await once(socket, "open");
    let nextId = 0; const pending = new Map(), exceptions = [];
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      const waiting = pending.get(message.id); if (!waiting) return;
      pending.delete(message.id); clearTimeout(waiting.timer);
      message.error ? waiting.reject(Error(message.error.message)) : waiting.resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolveCall, reject) => {
      const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(Error(`Browser timeout: ${method}`)); }, 10000);
      pending.set(id, { resolve: resolveCall, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails)); return result.result.value;
    };
    const waitFor = async expression => {
      for (let attempt = 0; attempt < 180; attempt++) { if (await evaluate(expression)) return; await delay(50); }
      assert.fail(`Browser condition: ${expression}`);
    };
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await send("Page.enable"); await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await callback({ send, evaluate, waitFor, click });
    assert.deepEqual(exceptions, []);
  } finally {
    socket?.close();
    if (chrome && chrome.exitCode === null) { chrome.kill(); await Promise.race([once(chrome, "exit"), delay(5000)]); }
    if (dirname(resolve(profile)) === resolve(tmpdir()) && profile.includes("drh-admin-browser-")) {
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
}
