import assert from "node:assert/strict";
import { withBrowser } from "../support/browser.mjs";

export async function verifyPersonnelDossierBrowser(base, { id, code, civil, initial, current }) {
  await withBrowser(async ({ send, evaluate, waitFor, click }) => {
    await send("Page.navigate", { url: base });
    await waitFor("!!document.querySelector('#login-form')");
    await evaluate("document.querySelector('#username').value='rh@example.com';document.querySelector('#password').value='rhrh';document.querySelector('#login-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-page=employees][data-action=navigate]')");
    await click('[data-page="employees"][data-action="navigate"]');
    await waitFor("!!document.querySelector('#employee-search')");
    await evaluate(`document.querySelector('#employee-search').value=${JSON.stringify(code)};document.querySelector('#employee-search').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#employee-search-form').requestSubmit()`);
    const open = `[data-action="employee-open"][data-employee-id="${id}"]`;
    await waitFor(`!!document.querySelector(${JSON.stringify(open)})`);
    assert.equal(await evaluate(`document.querySelector('main').textContent.includes(${JSON.stringify(civil.nin)})`), false,
      "the directory does not preload the protected dossier");
    await click(open);
    await waitFor("!!document.querySelector('[data-personnel-section=civil]')");
    assert.equal(await evaluate("document.querySelectorAll('[data-personnel-section]').length"), 3);
    for (const language of ["ar", "fr", "en"]) {
      await click(`[data-lang="${language}"]`);
      assert.ok(await evaluate(`document.querySelector('[data-personnel-section=civil]').textContent.includes(${JSON.stringify(civil.nin)})`));
      assert.ok(await evaluate(`document.querySelector('main').textContent.includes(${JSON.stringify(civil.phone)})`));
      for (const [section, data, key] of [["initial", initial, "recruitmentDecisionNumber"], ["current", current, "gradeDecisionNumber"]]) {
        const selector = `[data-personnel-section="${section}"]`;
        await evaluate(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});if(!element.open)element.querySelector('summary').click()})()`);
        assert.ok(await evaluate(`document.querySelector(${JSON.stringify(selector)}).open && document.querySelector(${JSON.stringify(selector)}).textContent.includes(${JSON.stringify(String(data[key]))})`));
      }
      assert.equal(await evaluate("document.querySelectorAll('main input, main textarea, main select').length"), 0,
        "the linked dossier is read only");
      await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), `mobile dossier fits in ${language}`);
      await send("Emulation.clearDeviceMetricsOverride");
    }
    await click('[data-action="employee-back"]');
    await waitFor("!!document.querySelector('#employee-search')");
    assert.equal(await evaluate("document.querySelector('#employee-search').value"), code);
    assert.equal(await evaluate("document.querySelectorAll('[data-personnel-section]').length"), 0);
    assert.equal(await evaluate(`document.querySelector('main').textContent.includes(${JSON.stringify(civil.nin)})`), false);
  });
}

export async function verifyPersonnelHistoryBrowser(base, id) {
  await withBrowser(async ({ send, evaluate, waitFor, click }) => {
    await send("Page.navigate", { url: base });
    await waitFor("!!document.querySelector('#login-form')");
    await evaluate("document.querySelector('#username').value='rh@example.com';document.querySelector('#password').value='rhrh';document.querySelector('#login-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-page=employees][data-action=navigate]')");
    await click('[data-page="employees"][data-action="navigate"]');
    const open = `[data-action="employee-open"][data-employee-id="${id}"]`;
    await waitFor(`!!document.querySelector(${JSON.stringify(open)})`);
    await click(open);
    await waitFor("!!document.querySelector('[data-personnel-history=rank]')");
    for (const lang of ["ar", "fr", "en"]) {
      await click(`[data-lang="${lang}"]`);
      assert.equal(await evaluate("document.querySelectorAll('[data-personnel-history]').length"), 3);
      for (const [kind, expected] of [["rank", "CORRECTED"], ["senior-position", "P-01"], ["senior-function", "Fonction libre de test"]]) {
        assert.ok(await evaluate(`document.querySelector('[data-personnel-history="${kind}"]').textContent.includes(${JSON.stringify(expected)})`));
      }
      assert.equal(await evaluate("document.querySelectorAll('main input, main textarea, main select, main [data-action^=career-history-], main [data-action=career-record-save]').length"), 0);
      await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), `read-only history fits ${lang}`);
      await send("Emulation.clearDeviceMetricsOverride");
    }
    await click('[data-action="employee-history-page"][data-kind="rank"][data-page="2"]');
    await waitFor('!!document.querySelector(\'[data-action="employee-history-page"][data-kind="rank"][data-page="1"]\')');
    assert.ok(await evaluate("document.querySelector('[data-personnel-history=rank]').textContent.includes('ARCHIVE-PAGE-48')"));
    assert.equal(await evaluate("document.querySelectorAll('main input, main textarea, main select').length"), 0);
    await click('[data-action="employee-back"]');
    await waitFor("!!document.querySelector('#employee-search')");
    assert.equal(await evaluate("document.querySelectorAll('[data-personnel-history]').length"), 0);
  });
}
