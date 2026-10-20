// Optional real browser check, called by the disposable-MySQL integration test.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyHistoryBrowser({ base, employeeId }) {
  const profile = await mkdtemp(join(tmpdir(), "drh-history-browser-"));
  let chrome, socket;
  const exceptions = [], failedModules = [];
  try {
    chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
      ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-component-update",
        "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
      { stdio: "ignore", windowsHide: true });
    let port, spawnError;
    chrome.on("error", error => { spawnError = error; });
    for (let attempt = 0; attempt < 100 && !port; attempt++) {
      if (spawnError) throw spawnError;
      try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); }
      catch { await delay(100); }
    }
    assert.ok(port, "headless Chrome starts");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(targets.find(item => item.type === "page").webSocketDebuggerUrl);
    await once(socket, "open");
    const pending = new Map(); let nextId = 0;
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
      if (message.method === "Network.responseReceived" && message.params.response.status >= 400 &&
          /\/src\//u.test(message.params.response.url)) failedModules.push(message.params.response.url);
      const request = pending.get(message.id);
      if (request) {
        pending.delete(message.id); clearTimeout(request.timer);
        message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
      }
    });
    function send(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
        pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
      return result.result.value;
    }
    async function waitFor(expression, label) {
      for (let attempt = 0; attempt < 160; attempt++) {
        if (await evaluate(expression)) return;
        await delay(50);
      }
      throw new Error(`Browser did not reach ${label}: ${await evaluate("document.body.innerText.slice(-1400)")}`);
    }
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const fill = data => evaluate(`(() => {
      for (const [name,value] of Object.entries(${JSON.stringify(data)})) {
        const control=document.querySelector('#career-history-form [name="'+name+'"]');
        if (!control) throw Error('Missing control '+name);
        control.value=value;
        control.dispatchEvent(new Event(control.tagName==='SELECT'?'change':'input',{bubbles:true}));
      }
    })()`);
    await send("Runtime.enable"); await send("Network.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base });
    await waitFor('!!document.querySelector("#login-form")', "login");
    await evaluate('document.querySelector("#username").value="rh@example.com";document.querySelector("#password").value="rhrh";document.querySelector("#login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
    await waitFor('!!document.querySelector("[data-action=toggle-career-menu]")', "RH dashboard");
    await click('[data-action="toggle-career-progression-menu"]');
    for (const [page, count, code] of [["careerRankHistory", 7, "BROWSER-R"], ["careerSeniorPositionHistory", 7, "BROWSER-P"], ["careerSeniorFunctionHistory", 15, "BROWSER-F"]]) {
      await click(`[data-page="${page}"]`);
      await waitFor(`!!document.querySelector('[data-action="career-history-choose"][data-employee-id="${employeeId}"]')`, "saved employee selector");
      assert.equal(await evaluate('!!document.querySelector(".career-employee-choices .record-card")'), true);
      const selectedNumber = await evaluate(`document.querySelector('[data-action="career-history-choose"][data-employee-id="${employeeId}"]').closest('.record-card').querySelector('dd').textContent.trim()`);
      await evaluate(`document.querySelector("#career-history-search-input").value = ${JSON.stringify(selectedNumber)}`);
      await evaluate('document.querySelector("#career-history-search").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
      await waitFor(`!!document.querySelector('[data-action="career-history-choose"][data-employee-id="${employeeId}"]:not(:disabled)')`, "filtered employee selector");
      await click(`[data-action="career-history-choose"][data-employee-id="${employeeId}"]`);
      await waitFor('!!document.querySelector("[data-action=career-history-new]")', "selected employee history");
      assert.equal(await evaluate(`document.querySelector('[data-action="page-return"]').dataset.page === ${JSON.stringify(page)}`), true);
      assert.equal(await evaluate(`document.querySelectorAll('[data-action="career-record-link"][data-employee-id="${employeeId}"]').length`), 10);
      await click('[data-action="page-return"]');
      await waitFor('!!document.querySelector("#career-history-search")', "return to employee list");
      assert.equal(await evaluate('document.querySelector("#career-history-search-input").value'), selectedNumber);
      assert.equal(await evaluate(`!!document.querySelector('[data-page="${page}"][aria-current="page"]')`), true);
      await waitFor(`!!document.querySelector('[data-action="career-history-choose"][data-employee-id="${employeeId}"]:not(:disabled)')`, "restored employee list");
      await click(`[data-action="career-history-choose"][data-employee-id="${employeeId}"]`);
      await waitFor('!!document.querySelector("[data-action=career-history-new]")', "reselected employee history");
      assert.equal(await evaluate('document.querySelectorAll("table.career-register thead th").length'), count + 1);
      await click('[data-action="career-history-new"]');
      await waitFor('!!document.querySelector("#career-history-form input")', "new event form");
      if (page === "careerRankHistory") {
        const rank = await evaluate('document.querySelector("[name=rank]").options[1].value');
        await fill({ rank, appointmentDate: "2099-01-01", decisionNo: code, decisionDate: "2010-01-01" });
        assert.ok(await evaluate('document.querySelector("[name=category]").value'), "category calculates before review");
        await evaluate('document.querySelector("#career-history-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
        assert.equal(await evaluate('document.querySelector("[name=appointmentDate]").getAttribute("aria-invalid")'), "true");
        assert.equal(await evaluate('document.querySelector("[name=decisionNo]").value'), code, "valid fields survive errors");
        await fill({ appointmentDate: "2010-01-01" });
      } else if (page === "careerSeniorPositionHistory") {
        const level = await evaluate('document.querySelector("[name=level]").options[1].value');
        await fill({ title: "رئيس مكتب تجريبي", level, decisionNo: code, decisionDate: "2011-01-01" });
        assert.ok(await evaluate('document.querySelector("[name=indexAllowance]").value'), "index allowance calculates immediately");
      } else {
        assert.equal(await evaluate('document.querySelector("[name=title]").type'), "text");
        const category = await evaluate('document.querySelector("[name=category]").options[1].value');
        await fill({ title: "وظيفة عليا تجريبية", category, interimDecisionNo: code, interimDecisionDate: "2012-01-01" });
        assert.equal(await evaluate('document.querySelectorAll("#career-history-form [name]").length'), 15);
      }
      await evaluate('document.querySelector("#career-history-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
      await waitFor('!!document.querySelector("[data-action=career-history-confirm]")', "save confirmation");
      assert.ok(await evaluate('document.querySelector("[data-action=career-history-confirm]").classList.contains("button--success")'));
      await click('[data-action="career-history-confirm"]');
      await waitFor(`!document.querySelector('.career-history-dialog') && !![...document.querySelectorAll('table.career-register tbody tr')].find(row=>row.textContent.includes(${JSON.stringify(code)}))`, "saved event in list");
      await evaluate(`[...document.querySelectorAll('table.career-register tbody tr')].find(row=>row.textContent.includes(${JSON.stringify(code)})).querySelector('[data-action="career-history-view"]').click()`);
      await click('[data-action="career-history-edit"]');
      await waitFor('!!document.querySelector("[data-action=career-history-action-confirm]")', "edit confirmation");
      await click('[data-action="career-history-action-confirm"]');
      await waitFor('!!document.querySelector("[name=reason]")', "correction form");
      await fill({ reason: "Verified by browser test", [page === "careerSeniorFunctionHistory" ? "interimDecisionNo" : "decisionNo"]: `${code}-EDIT` });
      await evaluate('document.querySelector("#career-history-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))');
      await click('[data-action="career-history-confirm"]');
      await waitFor(`!document.querySelector('.career-history-dialog') && !![...document.querySelectorAll('table.career-register tbody tr')].find(row=>row.textContent.includes('${code}-EDIT'))`, "saved correction");
      await click('[data-action="language"][data-lang="en"]');
      await click('[data-action="language"][data-lang="fr"]');
      await click('[data-action="language"][data-lang="ar"]');
      assert.equal(await evaluate('document.documentElement.dir'), "rtl");
      assert.equal(await evaluate('!!document.querySelector("[data-action=career-history-new]")'), true);
    }
    for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation", "careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory"]) {
      await click(`[data-action="career-record-link"][data-page="${page}"]`);
      await waitFor(`document.querySelectorAll('[data-action="career-record-link"][data-employee-id="${employeeId}"]').length === 10 && !!document.querySelector('[data-action="career-record-link"][data-page="${page}"][aria-current="page"]') && !!document.querySelector('[data-action="career-record-link"]:not(:disabled)')`, "linked section for same employee");
      assert.equal(await evaluate('!!document.querySelector(".career-employee-summary")'), true);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "Linked dossier fits an Arabic mobile screen");
    await click('[data-action="page-return"]');
    await waitFor('!!document.querySelector("#career-history-search")', "mobile employee selector");
    await waitFor(`!!document.querySelector('[data-action="career-history-choose"][data-employee-id="${employeeId}"]:not(:disabled)')`, "mobile employee cards");
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, "Employee cards fit a mobile screen");
    await send("Page.reload");
    await waitFor('!!document.querySelector("[data-page=careerSeniorFunctionHistory][aria-current=page]") && !!document.querySelector("#career-history-search")', "route after refresh");
    assert.deepEqual(failedModules, [], "all imported modules are served");
    assert.deepEqual(exceptions, [], "no browser JavaScript errors");
    console.log("Career history browser passed: three real saved forms, calculation, validation, confirmation, correction, languages and refresh.");
  } finally {
    socket?.close(); chrome?.kill();
    const owned = await realpath(profile);
    if (dirname(owned) !== await realpath(tmpdir()) || !basename(owned).startsWith("drh-history-browser-")) throw new Error("Invalid owned browser profile");
    await rm(owned, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
  }
}
