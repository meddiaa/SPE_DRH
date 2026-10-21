import assert from "node:assert/strict";
import test from "node:test";
import { access } from "node:fs/promises";
import { state } from "../src/app/state.js";
import { canPage } from "../src/app/access.js";
import { restorePageLocation } from "../src/app/location.js";
import { render } from "../src/views.js";
import { runtimeGrants } from "../server/db/runtime-grants.mjs";

test("payroll and help are absent in every role/language and stale links are rejected", () => {
  for (const role of ["employee", "hr", "admin"]) for (const lang of ["ar", "fr", "en"]) {
    const current = { ...structuredClone(state), signedIn: true, loading: false, role, lang, page: "dashboard",
      user: { displayName: "Synthetic", permissions: ["employees.view", "employees.manage", "payroll.view", "users.view"] } };
    assert.doesNotMatch(render(current), /data-page="(?:help|payroll)"|data-action="help"/u);
    for (const page of ["help", "payroll"]) {
      assert.equal(canPage(current, page), false);
      assert.equal(restorePageLocation(current, `#${page}`), "dashboard");
    }
  }
  assert.doesNotMatch(render({ ...structuredClone(state), lang: "fr", loading: false }), /data-action="help"/u);
});

test("retired source modules are removed", async () => {
  for (const file of ["server/features/payroll.mjs", "server/db/payroll.mjs", "src/features/hr/payroll-controller.js", "src/demo/payroll.js"]) {
    await assert.rejects(access(new URL(`../${file}`, import.meta.url)), { code: "ENOENT" });
  }
});

test("runtime grant plans exclude retained legacy payroll tables", () => {
  const sql = runtimeGrants({ database: "fixture", user: "runtime", tables: ["employees", "payroll_periods", "payroll_records", "payroll_elements", "payslips"] });
  assert.equal(sql.length, 1);
  assert.match(sql[0], /employees/u);
});
