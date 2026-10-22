import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { withBrowser } from "../support/browser.mjs";

export async function verifyAdminManagementBrowser({ base }) {
  await withBrowser(async employee => {
    await employee.send("Page.navigate", { url: base });
    await employee.waitFor("!!document.querySelector('#login-form')");
    await employee.click('[data-lang="en"]');
    await employee.evaluate("document.querySelector('#username').value='employee@example.com';document.querySelector('#password').value='employee';document.querySelector('#login-form').requestSubmit()");
    await employee.waitFor("!!document.querySelector('[data-action=new-request]')");
    await employee.click('[data-action="new-request"]');
    await employee.waitFor("!!document.querySelector('#request-category')");
    await employee.evaluate("document.querySelector('#request-category').value='attestation';document.querySelector('#request-category').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.equal(await employee.evaluate("document.querySelector('#request-document-type').textContent.includes('Browser document')"), false);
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
      assert.ok(await evaluate("/^[A-Za-z0-9_-]{20}$/.test(document.querySelector('#management-form').elements.password.value)"));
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
      await evaluate("document.querySelector('#catalog-search').value='nothing should match';document.querySelector('#catalog-search').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#catalog-kind-filter').value='certificat';document.querySelector('#catalog-kind-filter').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#catalog-status').value='retired';document.querySelector('#catalog-status').dispatchEvent(new Event('change',{bubbles:true}))");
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
      assert.equal(await evaluate("document.querySelector('#catalog-search').value"), "");
      assert.equal(await evaluate("document.querySelector('#catalog-kind-filter').value"), "all");
      assert.equal(await evaluate("document.querySelector('#catalog-status').value"), "active");
      assert.ok(await evaluate(`(() => {
        const row=document.querySelector('#catalog-results tbody tr');
        const rect=row.getBoundingClientRect();
        return row.textContent.includes('Browser document') && rect.top >= document.querySelector('.identity-band').getBoundingClientRect().bottom && rect.bottom <= innerHeight;
      })()`), "the newly created document is actually visible in the viewport, not merely present below the fold");
      await evaluate("document.querySelector('#catalog-search').value='excluded';document.querySelector('#catalog-search').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#catalog-status').value='retired';document.querySelector('#catalog-status').dispatchEvent(new Event('change',{bubbles:true}))");
      await click('[data-action="show-catalog-form"]');
      await evaluate(`(() => {
        const f=document.querySelector('#catalog-form');
        const values={kind:'attestation',nameFr:'Document navigateur',nameEn:'Browser document',nameAr:'وثيقة اختبار',templateLanguage:'en',templateTitle:'Different draft',templateBody:'Uncommitted wording: {{employeeName}}'};
        for(const [key,value] of Object.entries(values)) f.elements[key].value=value;
        f.requestSubmit();
      })()`);
      await click('[data-action="confirm-catalog-action"]');
      await waitFor("!!document.querySelector('[data-action=show-existing-catalog-type]')");
      assert.equal(await evaluate("document.querySelector('#catalog-form').elements.templateBody.value"), "Uncommitted wording: {{employeeName}}");
      await click('[data-action="show-existing-catalog-type"]');
      await waitFor("!document.querySelector('#catalog-form')");
      assert.ok(await evaluate(`(() => {
        const row=document.querySelector('.catalog-row--selected');const r=row.getBoundingClientRect();
        return row.textContent.includes('Browser document') && r.top >= document.querySelector('.identity-band').getBoundingClientRect().bottom && r.bottom <= innerHeight;
      })()`), "duplicate discovery reveals the existing row above any excluding filters");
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
      await click('[data-action="edit-shared-letterhead"]');
      await waitFor("!!document.querySelector('[name=letterheadFile]')");
      const { root } = await send("DOM.getDocument");
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#management-letterheadFile" });
      await send("DOM.setFileInputFiles", { nodeId, files: [fileURLToPath(new URL("../../assets/Entête Courriers Structures_Ar_Eng.docx", import.meta.url))] });
      await evaluate("document.querySelector('[name=letterheadFile]').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[name=reason]').value='Shared heading approved for testing';document.querySelector('[name=reason]').dispatchEvent(new Event('input',{bubbles:true}))");
      for (const language of ["ar", "fr", "en"]) {
        await click(`[data-lang="${language}"]`);
        assert.ok(await evaluate("document.querySelector('.admin-management-dialog').textContent.includes('Courriers Structures_Ar_Eng.docx')"));
        await verifyWizardMobileLayout();
      }
      await evaluate("document.querySelector('#management-form').requestSubmit()");
      await waitFor("!!document.querySelector('.shared-letterhead-preview')");
      assert.ok(await evaluate("document.querySelector('.shared-letterhead-preview').textContent.includes('Courriers Structures_Ar_Eng.docx')"));
      await click('[data-action="management-back"]');
      assert.ok(await evaluate("document.querySelector('.admin-management-dialog').textContent.includes('Courriers Structures_Ar_Eng.docx')"));
      await evaluate("document.querySelector('#management-form').requestSubmit()");
      await click('[data-action="management-save"]');
      await waitFor("!document.querySelector('.admin-management-dialog')");
      await click('[data-action="edit-shared-letterhead"]');
      await waitFor("!!document.querySelector('[name=letterheadFile]') && document.querySelector('.admin-management-dialog').textContent.includes('Courriers Structures_Ar_Eng.docx')");
      await click('[data-action="management-close"]');
      await waitFor("!document.querySelector('.admin-management-dialog')");
      await click('[data-lang="en"]');
      await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
    });
    await employee.click('[data-action="reload-catalog"]');
    await employee.waitFor("!!document.querySelector('#request-document-type') && document.querySelector('#request-document-type').textContent.includes('Browser document')");
    assert.equal(await employee.evaluate("document.querySelector('#request-category').value"), "attestation");
    await employee.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const language of ["ar", "fr", "en"]) {
      await employee.click(`[data-lang="${language}"]`);
      assert.ok(await employee.evaluate("document.documentElement.scrollWidth<=innerWidth"));
      assert.equal(await employee.evaluate("document.querySelector('#request-category').value"), "attestation");
    }
    await employee.send("Emulation.clearDeviceMetricsOverride");
    await employee.evaluate("document.querySelector('#request-document-type').value=Array.from(document.querySelector('#request-document-type').options).find(item=>item.textContent.includes('Browser document')).value;document.querySelector('#request-document-type').dispatchEvent(new Event('change',{bubbles:true}))");
    await employee.click('[data-action="request-next"]');
    await employee.waitFor("!!document.querySelector('[data-action=request-submit]')");
    await employee.click('[data-action="request-submit"]');
    await employee.waitFor("!!document.querySelector('[data-action=action-confirm]')");
    await employee.click('[data-action="action-confirm"]');
    await employee.waitFor("document.querySelector('#app').textContent.includes('Request submitted')");
    await employee.click('[data-action="my-requests"]');
    await employee.waitFor("document.querySelector('#app').textContent.includes('Browser document')");
  });
}
