import assert from "node:assert/strict";
import test from "node:test";
import { createDocumentController } from "../../src/features/documents/controller.js";
import { catalogResults, documentCatalog } from "../../src/features/admin/views.js";
import { requestForm } from "../../src/features/employee/views.js";

const templateDraft = {
  kind: "attestation",
  nameFr: "Attestation personnalisée",
  nameEn: "Custom certificate",
  nameAr: "شهادة مخصصة",
  templateLanguage: "fr",
  templateTitle: "Attestation de travail",
  templateBody: "Je certifie que {{employeeName}} travaille au ministère."
};

function setup(t, fetchImpl, overrides = {}) {
  t.mock.method(globalThis, "fetch", fetchImpl);
  const state = {
    signedIn: true,
    role: "admin",
    page: "documentCatalog",
    user: { permissions: ["catalog.manage"] },
    authEpoch: 5,
    csrfToken: "synthetic-csrf",
    lang: "en",
    documentCatalog: [],
    catalogLoading: false,
    catalogBusy: false,
    catalogError: "",
    catalogDraft: { kind: "attestation", nameFr: "", nameEn: "", nameAr: "" },
    catalogFormOpen: false,
    catalogConfirmAction: null,
    catalogConfirmTypeId: null,
    catalogSearch: "",
    catalogKindFilter: "all",
    catalogStatusFilter: "active",
    ...overrides
  };
  globalThis.fetch = fetchImpl;
  const flashes = [];
  const controller = createDocumentController({ state, flash: key => flashes.push(key), draw() {} });
  return { state, controller, flashes };
}

function catalogResponse(types) {
  return { status: 200, ok: true, headers: { get: () => "application/json" },
    json: async () => ({ types }) };
}

function createdResponse(type) {
  return { status: 201, ok: true, headers: { get: () => "application/json" },
    json: async () => ({ type }) };
}

function catalogForm(draft = templateDraft) {
  return { elements: Object.fromEntries(Object.entries(draft).map(([name, value]) => [name, { value }])) };
}

test("new catalog types become visible and editable after create even when previous filters excluded them", async t => {
  const existingType = { id: "old-type", kind: "certificat", active: true,
    names: { fr: "Ancien certificat", en: "Old certificate", ar: "شهادة قديمة" } };
  const createdType = { id: "custom-certificate", kind: "attestation", active: true,
    names: { fr: templateDraft.nameFr, en: templateDraft.nameEn, ar: templateDraft.nameAr },
    templateRevisionId: 12 };
  const calls = [];
  const { state, controller } = setup(t, async (path, options) => {
    calls.push({ path, options });
    return createdResponse(createdType);
  }, {
    documentCatalog: [existingType],
    catalogFormOpen: true,
    catalogSearch: "missing from old catalog",
    catalogKindFilter: "certificat",
    catalogStatusFilter: "retired"
  });

  controller.prepareCatalogType(catalogForm());
  await controller.confirmCatalogAction();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/admin/document-types");
  assert.deepEqual(JSON.parse(calls[0].options.body).template, {
    language: "fr", title: templateDraft.templateTitle, body: templateDraft.templateBody
  });
  assert.equal(state.catalogSearch, "");
  assert.equal(state.catalogKindFilter, "all");
  assert.equal(state.catalogStatusFilter, "active");
  assert.equal(state.documentCatalog[0].id, createdType.id, "the new type must be first, not below older entries");
  assert.equal(state.catalogRevealTypeId, createdType.id);
  const html = catalogResults(state);
  assert.match(html, /Custom certificate/u);
  assert.match(html, /data-action="edit-document-template" data-id="custom-certificate"/u);
});

test("a duplicate offers the saved entry and reveals it without discarding the unsaved text", async t => {
  const existingType = { id: "saved-convention", kind: "attestation", active: true,
    names: { fr: "Convention", en: "Agreement", ar: "اتفاقية" }, templateRevisionId: 12 };
  const draft = { ...templateDraft, nameFr: "Convention", templateBody: "Unsaved wording: {{employeeName}}" };
  const { state, controller } = setup(t, async () => ({ status: 409, ok: false,
    headers: { get: () => "application/json" },
    json: async () => ({ error: "Document type already exists", existingType }) }), {
    catalogFormOpen: true, catalogSearch: "not this document", catalogKindFilter: "certificat", catalogStatusFilter: "retired"
  });
  controller.prepareCatalogType(catalogForm(draft));
  await controller.confirmCatalogAction();
  assert.equal(state.catalogError, "catalogDuplicate");
  assert.equal(state.catalogFormOpen, true);
  assert.match(documentCatalog(state), /data-action="show-existing-catalog-type"/u);
  controller.showExistingCatalogType();
  assert.equal(state.catalogFormOpen, false);
  assert.equal(state.catalogDraft.templateBody, draft.templateBody);
  assert.equal(state.catalogSearch, "");
  assert.equal(state.catalogKindFilter, "all");
  assert.equal(state.catalogStatusFilter, "all");
  assert.equal(state.catalogRevealTypeId, existingType.id);
  assert.match(catalogResults(state), /data-catalog-type-id="saved-convention"/u);
});

test("duplicate discovery cannot mutate the catalog after the session changes", async t => {
  let respond;
  const { state, controller } = setup(t, () => new Promise(resolve => { respond = resolve; }), { catalogFormOpen: true });
  controller.prepareCatalogType(catalogForm());
  const pending = controller.confirmCatalogAction();
  state.authEpoch += 1;
  state.documentCatalog = [];
  respond({ status: 409, ok: false, headers: { get: () => "application/json" },
    json: async () => ({ existingType: { id: "previous-admin", active: true, kind: "attestation", names: templateDraft } }) });
  await pending;
  assert.deepEqual(state.documentCatalog, []);
  assert.equal(state.catalogDuplicateTypeId, null);
});

test("a catalog read started before duplicate discovery cannot erase the saved entry", async t => {
  const existingType = { id: "saved-convention", kind: "attestation", active: true,
    names: { fr: "Convention", en: "Agreement", ar: "اتفاقية" } };
  let resolveOldRead, reads = 0;
  const { state, controller } = setup(t, async (path, options = {}) => {
    if (options.method === "POST") return { status: 409, ok: false,
      headers: { get: () => "application/json" }, json: async () => ({ existingType }) };
    reads += 1;
    return reads === 1 ? new Promise(resolve => { resolveOldRead = resolve; }) : catalogResponse([existingType]);
  }, { catalogFormOpen: true });
  const oldRead = controller.loadCatalog();
  controller.prepareCatalogType(catalogForm());
  await controller.confirmCatalogAction();
  resolveOldRead(catalogResponse([]));
  await oldRead;
  assert.equal(reads, 2, "duplicate discovery also invalidates the older read snapshot");
  controller.showExistingCatalogType();
  assert.equal(state.catalogFormOpen, false);
  assert.equal(state.documentCatalog[0].id, existingType.id);
});

test("a catalog refresh requested during an older fetch runs after that fetch", async t => {
  const staleType = { id: "existing", kind: "attestation", active: true,
    names: { fr: "Ancienne attestation", en: "Old attestation", ar: "شهادة قديمة" } };
  const freshType = { id: "new-type", kind: "attestation", active: true,
    names: { fr: "Nouvelle attestation", en: "New attestation", ar: "شهادة جديدة" } };
  let resolveFirst;
  let calls = 0;
  const { state, controller } = setup(t, () => {
    calls += 1;
    if (calls === 1) return new Promise(resolve => { resolveFirst = resolve; });
    return Promise.resolve(catalogResponse([staleType, freshType]));
  }, { page: "newRequest" });

  const initialLoad = controller.loadCatalog();
  const requestedRefresh = controller.loadCatalog();
  resolveFirst(catalogResponse([staleType]));
  await Promise.all([initialLoad, requestedRefresh]);

  assert.equal(calls, 2);
  assert.ok(state.documentCatalog.some(type => type.id === freshType.id));
  Object.assign(state, { role: "employee", user: { displayName: "Synthetic Employee", employeeNumber: "TEST-7" },
    lang: "en", formKind: "attestation", step: 1, catalogLoading: false, catalogError: "" });
  assert.match(requestForm(state), /<option value="new-type"[^>]*>New attestation<\/option>/u);
});

test("a rejected create keeps the template draft available for correction", async t => {
  const { state, controller } = setup(t, async () => ({ status: 400, ok: false,
    headers: { get: () => "application/json" }, json: async () => ({ error: "invalid" }) }), {
    catalogFormOpen: true
  });

  controller.prepareCatalogType(catalogForm());
  await controller.confirmCatalogAction();

  assert.equal(state.catalogFormOpen, true);
  assert.equal(state.catalogConfirmAction, null);
  assert.equal(state.catalogError, "catalogInvalid");
  assert.equal(state.catalogDraft.templateBody, templateDraft.templateBody);
});

test("a pending catalog read cannot erase a successfully created type", async t => {
  const existingType = { id: "existing", kind: "attestation", active: true,
    names: { fr: "Ancienne attestation", en: "Old attestation", ar: "شهادة قديمة" } };
  const createdType = { id: "new-type", kind: "attestation", active: true,
    names: { fr: templateDraft.nameFr, en: templateDraft.nameEn, ar: templateDraft.nameAr },
    templateRevisionId: 19 };
  let resolveFirstRead;
  let getCalls = 0;
  const { state, controller } = setup(t, async (path, options = {}) => {
    if (path === "/api/document-types") {
      getCalls += 1;
      if (getCalls === 1) return new Promise(resolve => { resolveFirstRead = resolve; });
      return catalogResponse([existingType, createdType]);
    }
    assert.equal(path, "/api/admin/document-types");
    assert.equal(options.method, "POST");
    return createdResponse(createdType);
  }, { catalogFormOpen: true, documentCatalog: [existingType] });

  const initialRead = controller.loadCatalog();
  controller.prepareCatalogType(catalogForm());
  const create = controller.confirmCatalogAction();
  await create;
  resolveFirstRead(catalogResponse([existingType]));
  await initialRead;

  assert.equal(getCalls, 2);
  assert.ok(state.documentCatalog.some(type => type.id === createdType.id));
});

test("a catalog read that includes a new type does not duplicate it when create returns", async t => {
  const createdType = { id: "new-type", kind: "attestation", active: true,
    names: { fr: templateDraft.nameFr, en: templateDraft.nameEn, ar: templateDraft.nameAr },
    templateRevisionId: 19 };
  let resolveRead;
  let resolveCreate;
  const { state, controller } = setup(t, (path, options = {}) => {
    if (path === "/api/document-types") return new Promise(resolve => { resolveRead = resolve; });
    assert.equal(path, "/api/admin/document-types");
    assert.equal(options.method, "POST");
    return new Promise(resolve => { resolveCreate = resolve; });
  }, { catalogFormOpen: true });

  const catalogRead = controller.loadCatalog();
  controller.prepareCatalogType(catalogForm());
  const create = controller.confirmCatalogAction();
  resolveRead(catalogResponse([createdType]));
  await catalogRead;
  resolveCreate(createdResponse(createdType));
  await create;

  assert.equal(state.documentCatalog.filter(type => type.id === createdType.id).length, 1);
});

test("a failed trailing catalog refresh retains the successfully created type", async t => {
  const createdType = { id: "new-type", kind: "attestation", active: true,
    names: { fr: templateDraft.nameFr, en: templateDraft.nameEn, ar: templateDraft.nameAr },
    templateRevisionId: 19 };
  let resolveFirstRead;
  let getCalls = 0;
  const { state, controller } = setup(t, async (path, options = {}) => {
    if (path === "/api/document-types") {
      getCalls += 1;
      if (getCalls === 1) return new Promise(resolve => { resolveFirstRead = resolve; });
      return { status: 503, ok: false, headers: { get: () => "application/json" }, json: async () => ({}) };
    }
    assert.equal(path, "/api/admin/document-types");
    assert.equal(options.method, "POST");
    return createdResponse(createdType);
  }, { catalogFormOpen: true });

  const initialRead = controller.loadCatalog();
  controller.prepareCatalogType(catalogForm());
  await controller.confirmCatalogAction();
  resolveFirstRead(catalogResponse([]));
  await initialRead;

  assert.equal(getCalls, 2);
  assert.ok(state.documentCatalog.some(type => type.id === createdType.id));
  assert.equal(state.catalogError, "catalogUnavailable");
});

test("a pending catalog read cannot reactivate a successfully retired type", async t => {
  const activeType = { id: "retire-me", kind: "attestation", active: true,
    names: { fr: "Ancienne attestation", en: "Old attestation", ar: "شهادة قديمة" } };
  const retiredType = { ...activeType, active: false };
  let resolveFirstRead;
  let getCalls = 0;
  const { state, controller } = setup(t, async (path, options = {}) => {
    if (path === "/api/document-types") {
      getCalls += 1;
      if (getCalls === 1) return new Promise(resolve => { resolveFirstRead = resolve; });
      return catalogResponse([retiredType]);
    }
    assert.equal(path, "/api/admin/document-types/retire-me");
    assert.equal(options.method, "DELETE");
    return createdResponse(retiredType);
  }, { documentCatalog: [activeType] });

  const initialRead = controller.loadCatalog();
  controller.prepareCatalogRetirement(activeType.id);
  const retire = controller.confirmCatalogAction();
  await retire;
  resolveFirstRead(catalogResponse([activeType]));
  await initialRead;

  assert.equal(getCalls, 2);
  assert.equal(state.documentCatalog.find(type => type.id === activeType.id)?.active, false);
});

test("a pending read from an earlier auth epoch cannot replace the new session catalog", async t => {
  const staleType = { id: "old-session", kind: "attestation", active: true,
    names: { fr: "Ancienne attestation", en: "Old session", ar: "شهادة قديمة" } };
  const currentType = { id: "new-session", kind: "attestation", active: true,
    names: { fr: "Nouvelle attestation", en: "New session", ar: "شهادة جديدة" } };
  let resolveOldRead;
  let calls = 0;
  const { state, controller } = setup(t, () => {
    calls += 1;
    if (calls === 1) return new Promise(resolve => { resolveOldRead = resolve; });
    return Promise.resolve(catalogResponse([currentType]));
  }, { page: "newRequest" });

  const oldRead = controller.loadCatalog();
  state.authEpoch += 1;
  state.catalogLoading = false;
  const newRead = controller.loadCatalog();
  await newRead;
  resolveOldRead(catalogResponse([staleType]));
  await oldRead;

  assert.equal(calls, 2);
  assert.deepEqual(state.documentCatalog.map(type => type.id), [currentType.id]);
  assert.equal(state.catalogLoading, false);
});
