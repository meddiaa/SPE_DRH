import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "../../server/static.mjs";
import { createTooltips } from "../../src/ui/tooltips.js";
import { careerReviewGroups } from "../../src/features/hr/career-form-components.js";
import { civilStatusFields, civilStatusGroups } from "../../src/features/hr/civil-status-fields.js";
import { withBrowser } from "../support/browser.mjs";

test("tooltips tolerate non-browser UI test roots", () => {
  const controller = createTooltips({ root: {} });
  controller.sync("ar");
  controller.dispose();
});

test("review calculation failures keep visible status semantics", () => {
  const html = careerReviewGroups({ lang: "en", page: "careerCivilStatus", presentationMode: true,
    careerCalculationErrors: { internalCode: "SOURCE_ERROR" } }, civilStatusFields, civilStatusGroups, {});
  assert.match(html, /<small class="help-text" role="status">Calculation unavailable/u);
});

test("optional guidance is hidden, accessible, responsive and safe through redraws", async () => {
  const serve = createStaticHandler(fileURLToPath(new URL("../../", import.meta.url)));
  const fixture = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><body>
    <div id="app" style="padding:30px"><form id="fixture"><div class="field"><label for="nin">NIN</label><input id="nin" name="nin" value="123456789012345678" aria-describedby="nin-help"><p class="help-text" id="nin-help">Synthetic field guidance &lt;img src=x onerror=alert(1)&gt;</p></div>
    <div class="field"><label for="date">Date</label><input id="date" type="date"></div>
    <p class="form-error" role="alert">Synthetic validation error</p><p class="help-text" role="status">Synthetic unavailable reference</p><p class="notice">Synthetic unsaved warning</p><div class="page-heading"><p><span class="status-pill">Submitted</span></p></div><button id="outside" type="button">Other action</button></form></div>
    <script type="module">import {createTooltips} from '/src/ui/tooltips.js';import {render} from '/src/views.js';import {presentationState} from '/src/presentation/state.js';window.render=render;window.presentationState=presentationState;window.help=createTooltips({root:document.querySelector('#app')});help.sync('en');window.submits=0;document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();submits++});window.ready=true;</script></body></html>`;
  const server = createServer((request, response) => {
    if (request.url === "/fixture") { response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); response.end(fixture); }
    else void serve(request, response, new URL(request.url, "http://127.0.0.1").pathname);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await withBrowser(async ({ send, evaluate, waitFor, click }) => {
      await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/fixture` });
      await waitFor("window.ready && document.querySelectorAll('.help-tip__trigger').length===2");
      const tip = "document.querySelector('#nin-help')", trigger = "document.querySelector('.help-tip__trigger')";
      assert.equal(await evaluate(`${tip}.matches(':popover-open')`), false);
      assert.equal(await evaluate(`${tip}.getBoundingClientRect().height`), 0);
      assert.equal(await evaluate("document.querySelector('label[for=nin]').textContent"), "NIN");
      assert.equal(await evaluate("document.querySelectorAll('[role=alert], .notice, .help-text[role=status]').length"), 3);
      assert.equal(await evaluate("document.querySelector('.status-pill').getBoundingClientRect().height>0 && !document.querySelector('.status-pill').closest('.help-tip')"), true);
      assert.equal(await evaluate("document.querySelector('#nin-help img')===null"), true);
      const box = await evaluate(`(()=>{const r=${trigger}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box });
      await waitFor(`${tip}.matches(':popover-open')`);
      const pop = await evaluate(`(()=>{const r=${tip}.getBoundingClientRect();return {x:r.x+10,y:r.y+10}})()`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...pop });
      assert.equal(await evaluate(`${tip}.matches(':popover-open')`), true);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      assert.equal(await evaluate(`${tip}.matches(':popover-open')`), false);
      await evaluate(`${trigger}.focus()`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", modifiers: 8 });
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab" });
      await waitFor(`${tip}.matches(':popover-open')`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      await click(".help-tip__trigger");
      await waitFor(`${tip}.matches(':popover-open')`);
      await click("#outside");
      await waitFor(`!${tip}.matches(':popover-open')`);
      for (const lang of ["ar", "fr", "en"]) {
        await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
        await evaluate(`document.documentElement.lang='${lang}';document.documentElement.dir='${lang}'==='ar'?'rtl':'ltr';help.sync('${lang}')`);
        await evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
        await send("Emulation.setTouchEmulationEnabled", { enabled: true });
        const touch = await evaluate(`(()=>{const r=${trigger}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
        await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
        await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await waitFor(`${tip}.matches(':popover-open')`);
        const bounds = await evaluate(`(()=>{const r=${tip}.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,label:${trigger}.getAttribute('aria-label')}})()`);
        assert.ok(bounds.left >= 8 && bounds.right <= bounds.width - 8 && bounds.top >= 8 && bounds.bottom <= bounds.height - 8, JSON.stringify(bounds));
        assert.ok(bounds.label.length > 0);
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      }
      await send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await evaluate("document.querySelector('#app').insertAdjacentHTML('beforeend','<p class=section-note>Dynamic optional guidance</p>')");
      await waitFor("document.querySelectorAll('.help-tip__trigger').length===3");
      await evaluate("help.sync('en');help.sync('en')");
      assert.equal(await evaluate("document.querySelectorAll('.help-tip__trigger').length"), 3);
      await evaluate("document.querySelector('#nin-help').setAttribute('role','status');document.querySelector('#nin-help').textContent='Synthetic live calculation failure'");
      await waitFor("!document.querySelector('#nin-help').closest('.help-tip') && document.querySelector('#nin-help').getBoundingClientRect().height>0");
      await evaluate("document.querySelector('#nin-help').removeAttribute('role')");
      await waitFor("!!document.querySelector('#nin-help').closest('.help-tip')");
      assert.equal(await evaluate("document.querySelectorAll('.help-tip__trigger').length"), 3);
      await evaluate("document.querySelector('#nin-help').setAttribute('data-help-essential','')");
      await waitFor("!document.querySelector('#nin-help').closest('.help-tip')");
      assert.equal(await evaluate("document.querySelector('#nin-help').getAttribute('role')==='tooltip'"), false);
      await evaluate("document.querySelector('#nin-help').removeAttribute('data-help-essential')");
      await waitFor("!!document.querySelector('#nin-help').closest('.help-tip')");
      assert.equal(await evaluate("document.querySelectorAll('.help-tip__trigger').length"), 3);
      assert.equal(await evaluate("document.querySelector('#nin').value"), "123456789012345678");
      assert.equal(await evaluate("window.submits"), 0);
      for (const lang of ["ar", "fr", "en"]) {
        for (const [role, page] of [["employee", "newRequest"], ["hr", "careerCivilStatus"], ["admin", "documentCatalog"]]) {
          await evaluate(`(()=>{const state=presentationState('${role}','${lang}');state.page='${page}';if(state.role==='hr')state.careerSectionMode='form';document.documentElement.lang=state.lang;document.documentElement.dir=state.lang==='ar'?'rtl':'ltr';document.querySelector('#app').innerHTML=render(state);help.sync(state.lang)})()`);
          assert.ok(await evaluate("document.querySelectorAll('.help-tip__trigger').length>0"));
          assert.equal(await evaluate("document.querySelectorAll(':popover-open').length"), 0);
          assert.equal(await evaluate("[...document.querySelectorAll('.help-tip__content')].every(tip=>tip.getBoundingClientRect().height===0)"), true);
          assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth"), true);
        }
      }
      await evaluate(`document.querySelector('#app').innerHTML='<div class="modal-backdrop"><section role="dialog" class="confirm-dialog" style="max-height:120px;overflow:hidden"><div class="field"><label for="modal-field">Modal field</label><input id="modal-field"><p id="modal-help" class="help-text">Synthetic long guidance that must remain visible above its dialog without being clipped by its overflow.</p></div></section></div>';window.dialogEscape=0;document.addEventListener('keydown',event=>{if(event.key==='Escape')window.dialogEscape++});help.sync('en')`);
      await click(".help-tip__trigger");
      assert.equal(await evaluate("(()=>{const tip=document.querySelector('#modal-help'),r=tip.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.bottom-4)?.closest('[role=tooltip]')===tip})()"), true);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
      assert.equal(await evaluate("window.dialogEscape"), 0);
      await evaluate("help.dispose()");
      assert.equal(await evaluate("document.querySelectorAll(':popover-open').length"), 0);
    });
  } finally { await new Promise(resolve => server.close(resolve)); }
});
