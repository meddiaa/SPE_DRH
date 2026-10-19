import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createDocumentController } from "../../src/features/documents/controller.js";
import { createAccessController } from "../../src/features/access/controller.js";
import { requestListPath, requestPageMetadata, updateRequestPageSummary } from "../../src/api/request.js";
import { requestPagination } from "../../src/ui/components.js";
import { navigation } from "../../src/ui/navigation.js";
import { requestListQuery } from "../../server/lib/request-list-query.mjs";

const response = body => ({ status: 200, ok: true, headers: { get: () => "application/json" }, json: async () => body });
const metadata = { page: 2, pageSize: 25, pageCount: 21, total: 510, summary: { submitted: 500, issued: 10 } };

test("list query validation rejects identity overrides, duplicate fields and unbounded page/filter values", () => {
  for (const kind of ["document", "leave", "account"]) {
    for (const query of ["?employeeId=1", "?page=1&page=2", "?page=0", "?page=9999999", "?q=%00", "?q=" + "x".repeat(101)]) {
      assert.equal(requestListQuery(`/api/list${query}`, kind), null);
    }
  }
  assert.equal(requestListQuery("/?role=admin", "document"), null);
  assert.equal(requestListQuery("/?role=unknown", "account"), null);
  assert.equal(requestListQuery("/?status=unknown", "leave"), null);
  assert.equal(requestListQuery("/?issued=0", "leave"), null);
  assert.equal(requestListQuery("/?page=2&q=Old&status=submitted", "document").page, 2);
  assert.equal(requestListPath("document", { page: 2, q: "Older", status: "submitted" }), "/api/document-requests?page=2&q=Older&status=submitted");
});

test("older paged searches supersede stale responses without altering global sidebar counts", async t => {
  const state = { ...structuredClone(initialState), signedIn: true, role: "hr", page: "requests", lang: "en",
    user: { permissions: ["requests.view"] }, search: "Older", filter: "submitted" };
  const pending = [];
  t.mock.method(globalThis, "fetch", (path) => new Promise(resolve => pending.push({ path, resolve })));
  const controller = createDocumentController({ state, draw() {}, flash() {} });
  const old = controller.loadRequests(2);
  state.search = "Corrected";
  const recent = controller.loadRequests(3);
  assert.equal(pending[0].path, "/api/document-requests?page=2&q=Older&status=submitted");
  pending[1].resolve(response({ ...metadata, page: 3, requests: [{ id: 7, status: "submitted" }] }));
  await recent;
  pending[0].resolve(response({ ...metadata, requests: [{ id: 8, status: "submitted" }] }));
  await old;
  assert.equal(state.requests[0].id, 7); assert.equal(state.documentRequestPage.page, 3);
  state.role = "employee"; state.page = "myRequests"; state.user.permissions = ["requests.view_own"];
  state.requests = [{ id: 7, status: "submitted", employee: "self" }];
  const html = navigation(state);
  assert.match(html, />500<\/span>/u);
  assert.match(requestPagination(state, "document"), /data-page="4"/u);
});

test("account paging sends filters to the server and keeps the full account total", async t => {
  const state = { ...structuredClone(initialState), signedIn: true, role: "admin", page: "users",
    user: { permissions: ["users.view"] }, userSearch: "Test Account", userRole: "hr" };
  t.mock.method(globalThis, "fetch", async path => {
    assert.equal(path, "/api/admin/users?page=2&q=Test+Account&role=hr");
    return response({ page: 2, total: 40, pageCount: 2, totalAccounts: 510, users: [{ id: "1" }] });
  });
  await createAccessController({ state, draw() {} }).loadUsers(2);
  assert.equal(state.accessUserPage.totalAccounts, 510);
  assert.equal(state.accessUsers.length, 1);
});

test("confirmed workflow changes update global badges without counting only the visible page", () => {
  let page = requestPageMetadata(metadata);
  page = updateRequestPageSummary(page, { status: "submitted" }, { status: "approved" });
  assert.equal(page.summary.submitted, 499); assert.equal(page.summary.approved, 1);
  page = updateRequestPageSummary(page, null, { status: "submitted" });
  assert.equal(page.summary.submitted, 500);
  const leave = updateRequestPageSummary({ summary: { approved: 10, issued: 5 } },
    { status: "approved", documentAvailable: false }, { status: "approved", documentAvailable: true }, "leave");
  assert.equal(leave.summary.approved, 10); assert.equal(leave.summary.issued, 6);
});
