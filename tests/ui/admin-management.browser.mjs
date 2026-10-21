import assert from "node:assert/strict";
import { withBrowser } from "../support/browser.mjs";

export async function verifyAdminManagementBrowser({ base }) {
  await withBrowser(async ({ send, evaluate, waitFor, click }) => {
    async function verifyWizardMobileLayout() {
      await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.admin-management-dialog').scrollWidth<=document.querySelector('.admin-management-dialog').clientWidth"));
      await send("Emulation.clearDeviceMetricsOverride");
    }
    await send("Page.navigate", { url: base }); await waitFor("!!document.querySelector('#login-form')");
    await click('[data-lang="en"]');
    await evaluate("document.querySelector('#username').value='admin';document.querySelector('#password').value='admin';document.querySelector('#login-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-page=users][data-action=navigate]')");
    await click('[data-page="users"][data-action="navigate"]');
    await click('[data-action="create-user-account"]');
    await waitFor("!!document.querySelector('.account-employee-card')");
    await verifyWizardMobileLayout();
    await evaluate("Array.from(document.querySelectorAll('.account-employee-card')).find(item=>item.textContent.includes('ADMIN-TEST-5')).querySelector('[data-action=management-select-employee]').click()");
    await waitFor("!!document.querySelector('#management-form [name=password]')");
    await click('[data-action="management-generate-password"]');
    assert.ok(await evaluate("document.querySelector('#management-form').elements.password.value.length >= 24"));
    await evaluate("window.syntheticGeneratedCredential = document.querySelector('#management-form').elements.password.value");
    for (const language of ["ar", "fr", "en"]) {
      await click(`[data-lang="${language}"]`);
      assert.ok(await evaluate("document.querySelector('#management-form').elements.password.value===window.syntheticGeneratedCredential && document.querySelector('#management-form').elements.confirmPassword.value===window.syntheticGeneratedCredential"));
      await verifyWizardMobileLayout();
    }
    await evaluate("delete window.syntheticGeneratedCredential");
    await evaluate(`(() => {
      const f=document.querySelector('#management-form');
      f.elements.username.value='browser.employee@example.test'; f.elements.role.value='employee';
      f.elements.password.value='Synthetic-browser-password-1234!';f.elements.confirmPassword.value=f.elements.password.value;
      f.requestSubmit();
    })()`);
    await waitFor("!!document.querySelector('[data-action=management-save]')");
    assert.equal(await evaluate("document.querySelector('.admin-management-dialog').textContent.includes('Synthetic-browser-password')"), false);
    await verifyWizardMobileLayout();
    await click('[data-action="management-back"]');
    assert.equal(await evaluate("document.querySelector('#management-form').elements.password.value"), "Synthetic-browser-password-1234!");
    await evaluate("document.querySelector('#management-form').requestSubmit()");
    await click('[data-action="management-save"]');
    await waitFor("!document.querySelector('.admin-management-dialog') && document.querySelector('#user-results').textContent.includes('browser.employee@example.test')");
    await click('[data-page="documentCatalog"][data-action="navigate"]');
    await waitFor("!!document.querySelector('[data-action=show-catalog-form]:not(:disabled)')");
    await click('[data-action="show-catalog-form"]');
    await evaluate(`(() => {
      const f=document.querySelector('#catalog-form');
      const values={kind:'attestation',nameFr:'Document navigateur',nameEn:'Browser document',nameAr:'وثيقة اختبار',templateLanguage:'en',templateTitle:'Browser document',templateBody:'Employee: '};
      for(const [key,value] of Object.entries(values)) f.elements[key].value=value;
      f.elements.templateBody.focus(); f.elements.templateBody.setSelectionRange(f.elements.templateBody.value.length,f.elements.templateBody.value.length);
    })()`);
    await click('[data-action="template-insert-field"][data-key="employeeName"]');
    assert.equal(await evaluate("document.querySelector('#catalog-form').elements.templateBody.value"), "Employee: {{employeeName}}");
    await evaluate("document.querySelector('#catalog-form').requestSubmit()");
    await waitFor("!!document.querySelector('[data-action=confirm-catalog-action]')");
    assert.ok(await evaluate("document.querySelector('[aria-labelledby=catalog-confirm-title]').textContent.includes('{{employeeName}}')"));
    await click('[data-action="confirm-catalog-action"]'); await waitFor("!document.querySelector('#catalog-form') && document.querySelector('#catalog-results').textContent.includes('Browser document')");
    await evaluate("Array.from(document.querySelectorAll('#catalog-results tr')).find(row=>row.textContent.includes('Browser document')).querySelector('[data-action=edit-document-template]').click()");
    await waitFor("!!document.querySelector('#management-form [name=templateBody]')");
    await evaluate("document.querySelector('[name=templateBody]').value='Updated: {{employeeName}}';document.querySelector('[name=templateBody]').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[name=reason]').value='Reviewed wording for testing';document.querySelector('[name=reason]').dispatchEvent(new Event('input',{bubbles:true}))");
    for (const language of ["ar", "fr", "en"]) {
      await click(`[data-lang="${language}"]`);
      assert.equal(await evaluate("document.querySelector('[name=templateBody]').value"), "Updated: {{employeeName}}");
    }
    await evaluate("document.querySelector('#management-form').requestSubmit()");
    await click('[data-action="management-save"]');
    await waitFor("!document.querySelector('.admin-management-dialog') && Array.from(document.querySelectorAll('#catalog-results tr')).some(row=>row.textContent.includes('Browser document'))");
    await evaluate("Array.from(document.querySelectorAll('#catalog-results tr')).find(row=>row.textContent.includes('Browser document')).querySelector('[data-action=edit-document-template]').click()");
    await waitFor("!!document.querySelector('[name=templateBody]')");
    assert.equal(await evaluate("document.querySelector('[name=templateBody]').value"), "Updated: {{employeeName}}");
    await click('[data-action="management-close"]'); await waitFor("!document.querySelector('.admin-management-dialog')");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  });
}
