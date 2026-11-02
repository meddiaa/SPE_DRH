import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "../server/static.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("refreshed role URLs canonicalize safely and retain role checks", async () => {
  const serve = createStaticHandler(root, async request => {
    const role = request.headers["x-test-role"];
    return role ? { session: { user: { role } } } : null;
  });
  const server = createServer((request, response) => {
    void serve(request, response, new URL(request.url, "http://localhost").pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    for (const [path, role] of [["employee", "employee"], ["hr", "hr"], ["rh", "hr"], ["admin", "admin"]]) {
      const redirect = await fetch(`${base}/${path}/`, { redirect: "manual", headers: { "x-test-role": role } });
      assert.equal(redirect.status, 308);
      assert.equal(redirect.headers.get("location"), `/${path}`);
      const refreshed = await fetch(new URL(redirect.headers.get("location"), base), { headers: { "x-test-role": role } });
      assert.equal(refreshed.status, 200);
      assert.match(refreshed.headers.get("content-type"), /text\/html/u);
      const stylesheet = await fetch(new URL("styles.css", refreshed.url));
      assert.equal(stylesheet.status, 200);
    }
    assert.equal((await fetch(`${base}/hr/`, { method: "HEAD", redirect: "manual" })).status, 308);
    assert.equal((await fetch(`${base}/hr/`, { method: "POST", redirect: "manual" })).status, 405);
    assert.equal((await fetch(`${base}/employee`, { redirect: "manual" })).status, 302);
    assert.equal((await fetch(`${base}/employee`, { headers: { "x-test-role": "rh" } })).status, 403);
    assert.equal((await fetch(`${base}/hr`, { redirect: "manual" })).status, 302);
    assert.equal((await fetch(`${base}/hr`, { headers: { "x-test-role": "employee" } })).status, 403);
    assert.equal((await fetch(`${base}/employee/unknown`, { headers: { "x-test-role": "employee" } })).status, 404);
    assert.equal((await fetch(`${base}/server/server.mjs`, { headers: { "x-test-role": "employee" } })).status, 404);
    for (const module of ["fields", "views", "controller"]) {
      const result = await fetch(`${base}/src/features/hr/civil-status-${module}.js`);
      assert.equal(result.status, 200, `The browser must be able to load the ${module} module`);
      assert.match(result.headers.get("content-type"), /javascript/u);
    }
    const logo = await fetch(`${base}/assets/img-20260423-wa0000_69ea021f576a0.jpg`);
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Array.from(new Uint8Array(await logo.arrayBuffer()).slice(0, 3)), [255, 216, 255], "Serve the supplied logo as a JPEG image");
    const currentLogo = await fetch(`${base}/assets/logo_Minist%C3%A8re%20des%20Hydrocarbures_fond%20blanc.png`);
    assert.equal(currentLogo.status, 200);
    assert.equal(currentLogo.headers.get("content-type"), "image/png");
    assert.deepEqual(Array.from(new Uint8Array(await currentLogo.arrayBuffer()).slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    for (const file of ["NotoSansArabic-Regular.ttf", "NotoSansArabic-Bold.ttf", "DIWANI%20BENT.TTF"]) {
      const font = await fetch(`${base}/assets/fonts/${file}`);
      assert.equal(font.status, 200, "Arabic fonts must be available from the portal itself");
      assert.equal(font.headers.get("content-type"), "font/ttf");
      const bytes = new Uint8Array(await font.arrayBuffer());
      assert.deepEqual(Array.from(bytes.slice(0, 4)), [0, 1, 0, 0], "Serve a TrueType font, not an error page");
    }
    for (const file of ["career-export-components", "career-export-controller", "career-form-components", "career-form-controller", "career-action-confirmation", "career-field-validation", "career-calculations", "career-registry-filters", "career-section-controller", "career-register-fields", "career-register-views", "career-workbook-data", "career-workbook-logic", "administrative-status-fields", "administrative-status-views", "administrative-status-controller"]) {
      const result = await fetch(`${base}/src/features/hr/${file}.js`);
      assert.equal(result.status, 200);
      assert.match(result.headers.get("content-type"), /javascript/u);
    }
    const printStyles = await fetch(`${base}/src/features/hr/career-print.css`);
    assert.equal(printStyles.status, 200);
    assert.match(printStyles.headers.get("content-type"), /text\/css/u);
    for (const module of ["src/shared/ministry-papers.js", "src/demo/ministry-catalog.js", "src/features/documents/paper-fields.js", "src/features/documents/manual-signature.js", "src/features/notifications/controller.js", "src/features/notifications/views.js"]) {
      const result = await fetch(`${base}/${module}`);
      assert.equal(result.status, 200, "Ministry paper modules must load in the browser");
      assert.match(result.headers.get("content-type"), /javascript/u);
    }
    for (const module of ["src/app/location.js", "src/shared/algeria-geography.js", "src/shared/algeria-geography-data.js", "src/shared/career-dates.js", "src/features/hr/civil-status-rules.js", "src/features/hr/career-select-options.js", "src/features/hr/career-filter-views.js", "src/features/hr/career-reference-fields.js", "src/features/admin/career-reference-management.js", "src/features/admin/career-reference.css"]) {
      assert.equal((await fetch(`${base}/${module}`)).status, 200, "New shared form modules must be available");
    }
    for (const path of ["/.env", "/docs/careers-civil-status.md", "/docs/ministry-template-inventory.md", "/docs/ministry-template-fields.json", "/server/templates/ministry/visa-attestation.docx", "/server/templates/ministry/fields.json", "/server/templates/ministry/letterhead.json", "/assets/fonts/MTCORSVA.TTF", "/assets/fonts/DIWANLTR.TTF", "/server/lib/ministry-letterhead.mjs", "/assets/Ent%C3%AAte%20Courriers%20Structures_Ar_Eng.docx", "/server/lib/word-to-pdf.ps1", "/assets/personnel.xlsm", "/assets/Attestation_fr_visa.docx", "/server/db/leave-papers.mjs", "/server/lib/ministry-paper.mjs", "/database/reference/geography/communes-source.json", "/scripts/build-geography.mjs"]) {
      assert.equal((await fetch(`${base}${path}`)).status, 404);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("missing browser pages provide translated recovery while assets and API errors stay non-HTML", async () => {
  const serve = createStaticHandler(root, async () => null);
  const server = createServer((request, response) => {
    void serve(request, response, new URL(request.url, "http://localhost").pathname);
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const result = await fetch(`${base}/missing-page?private=synthetic`, { headers: { Accept: "text/html", "Accept-Language": "fr" } });
    assert.equal(result.status, 404);
    assert.match(result.headers.get("content-type"), /text\/html/);
    const html = await result.text();
    assert.match(html, /lang="fr"/); assert.match(html, /href="\/"/);
    assert.match(html, /404/); assert.doesNotMatch(html, /private=|synthetic|missing-page/);
    const head = await fetch(`${base}/missing-page`, { method: "HEAD", headers: { Accept: "text/html" } });
    assert.equal(head.status, 404); assert.equal(await head.text(), "");
    for (const path of ["/src/missing.js", "/assets/missing.png", "/api/missing"]) {
      const response = await fetch(`${base}${path}`, { headers: { Accept: "text/html" } });
      assert.equal(response.status, 404);
      assert.match(response.headers.get("content-type"), /application\/json/);
      assert.equal((await response.json()).code, "NOT_FOUND");
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});
