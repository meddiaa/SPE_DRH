import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { createCareerController } from "../../src/features/hr/career-controller.js";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function careerState(overrides = {}) {
  return {
    ...structuredClone(initialState),
    signedIn: true,
    role: "hr",
    page: "careers",
    user: { permissions: ["employees.manage"] },
    careerSectionMode: "dossier",
    careerSelectedEmployeeId: "10",
    careerEmployees: [{ id: 10 }, { id: 22 }],
    careerDetail: {
      id: 10,
      careerVersion: 1,
      direction: { id: 4 },
      position: { id: 3 },
      grade: { id: 2 },
      careerEvents: []
    },
    careerFormOpen: true,
    careerFormPhase: "confirm",
    careerDraft: {
      type: "PROMOTION", effectiveDate: "2026-01-01", decisionNumber: "DEC-1",
      decisionDate: "2026-01-01", description: "promotion", directionId: 4, positionId: 3, gradeId: 5
    },
    careerBusy: false,
    careerError: "",
    ...overrides
  };
}

function response(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => "application/json" },
    json: async () => body
  };
}

async function withDeferredFetch(run) {
  const originalFetch = globalThis.fetch;
  try {
    await run();
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  }
}

test("career controller ignores invalidated save and options responses and list results", async t => {
  await t.test("a rejected stale save cannot replace the new context error or busy state", async () => {
    await withDeferredFetch(async () => {
      const request = deferred();
      globalThis.fetch = () => request.promise;
      const state = careerState();
      const controller = createCareerController({ state, draw() {} });
      const saving = controller.confirmEvent();
      assert.equal(state.careerBusy, true);

      controller.invalidate();
      state.page = "careerCurrentSituation";
      state.careerSectionMode = "list";
      state.careerSelectedEmployeeId = "22";
      state.careerDetail = { id: 22, careerVersion: 8 };
      state.careerBusy = true;
      state.careerError = "careerSaveUnavailable";

      request.reject(new Error("stale save rejected"));
      await saving;

      assert.equal(state.careerSelectedEmployeeId, "22");
      assert.equal(state.careerError, "careerSaveUnavailable");
      assert.equal(state.careerBusy, true);
      assert.equal(state.careerDetail.id, 22);
    });
  });

  await t.test("cancelled event ignores a rejected deferred options request", async () => {
    await withDeferredFetch(async () => {
      const request = deferred();
      globalThis.fetch = () => request.promise;
      const state = careerState({ careerFormOpen: false, careerFormPhase: "edit" });
      const controller = createCareerController({ state, draw() {} });

      controller.beginEvent();
      assert.equal(state.careerOptionsLoading, true);
      controller.cancelEvent();
      assert.equal(state.careerFormOpen, false);
      assert.equal(state.careerOptionsLoading, false);

      request.reject(new Error("cancelled options request rejected"));
      await new Promise(setImmediate);

      assert.notEqual(state.careerError, "careerOptionsUnavailable");
      assert.equal(state.careerOptionsLoading, false);
      assert.equal(state.careerFormOpen, false);
    });
  });

  await t.test("a deferred list response cannot restore PII after entering form mode", async () => {
    await withDeferredFetch(async () => {
      const request = deferred();
      globalThis.fetch = () => request.promise;
      const state = careerState({
        careerSectionMode: "list",
        careerEmployees: [],
        careerSelectedEmployeeId: null,
        careerDetail: null,
        careerFormOpen: false,
        careerLoading: false
      });
      const controller = createCareerController({ state, draw() {} });

      const loading = controller.loadEmployees();
      assert.equal(state.careerLoading, true);
      controller.invalidate();
      state.careerSectionMode = "form";
      state.careerLoading = false;
      state.careerEmployees = [];

      request.resolve(response(200, {
        employees: [{ id: 77, firstName: "Stale", lastName: "Employee", internalCode: "PRIVATE" }],
        page: 1, pageSize: 25, total: 1
      }));
      await loading;

      assert.deepEqual(state.careerEmployees, []);
      assert.equal(state.careerLoading, false);
      assert.equal(state.careerTotal, 0);
    });
  });
});
