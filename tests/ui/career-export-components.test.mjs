import assert from "node:assert/strict";
import test from "node:test";
import { careerExportConfirmation, careerExportErrorView, careerExportButton, careerPrintButton } from "../../src/features/hr/career-export-components.js";
import { careerRegister } from "../../src/features/hr/career-register-views.js";
import { careerRecordLinks } from "../../src/features/hr/career-record-components.js";
import { civilStatus } from "../../src/features/hr/civil-status-views.js";
import { administrativeStatus } from "../../src/features/hr/administrative-status-views.js";
import { createCivilStatusController } from "../../src/features/hr/civil-status-controller.js";
import { createAdministrativeStatusController } from "../../src/features/hr/administrative-status-controller.js";

const base = overrides => ({
  lang: "en", signedIn: true, role: "hr", presentationMode: false, page: "careerCivilStatus",
  user: { permissions: ["employees.view", "employees.manage", "employees.export"] }, careerSectionMode: "list",
  careerExportAction: null, careerExportBusy: false, careerExportError: "",
  careerEmployees: [], careerTotal: 0, careerPage: 1, careerPageSize: 20,
  careerSearch: "", careerNameFilter: "", careerCodeFilter: "", careerStatusFilter: "",
  ...overrides
});

test("register export requires both consultation and export permissions outside presentation", () => {
  assert.equal(careerExportButton(base({ user: { permissions: ["employees.view"] } })), "");
  assert.match(careerRegister(base()), /data-action="career-export-request"/u);
  for (const state of [
    base({ signedIn: false }), base({ role: "admin" }), base({ user: { permissions: ["employees.manage"] } }),
    base({ presentationMode: true })
  ]) assert.doesNotMatch(careerRegister(state), /data-action="career-export-request"/u);
});

test("print is available only on the first edit step of a loaded saved record", () => {
  const record = base({ careerSectionMode: "form", careerRecordMode: "edit", careerSelectedEmployeeId: "17",
    careerRecordVersion: 3, careerRecords: { civil: { version: 3 }, initial: null, current: null },
    civilStatusPhase: "edit", civilStatusStep: 1 });
  assert.match(careerPrintButton(record), /data-action="career-print-request"/u);
  assert.doesNotMatch(careerRecordLinks(record), /data-action="career-print-request"/u);
  for (const state of [
    { ...record, presentationMode: true }, { ...record, careerRecordMode: "create" },
    { ...record, careerRecordVersion: 0 }, { ...record, careerRecords: { civil: { version: 0 } } },
    { ...record, careerSelectedEmployeeId: null }, { ...record, civilStatusPhase: "loading" },
    { ...record, civilStatusPhase: "review" }, { ...record, civilStatusStep: 2 }
  ]) assert.equal(careerPrintButton(state), "");
});

test("all three forms place Print beside Next and Close, hide it on Next, and restore it on Back", () => {
  for (const lang of ["ar", "fr", "en"]) for (const [page, section] of [
    ["careerCivilStatus", "civil"], ["careerInitialSituation", "initial"], ["careerCurrentSituation", "current"]
  ]) {
    const civil = section === "civil";
    const state = base({ page, lang, careerSectionMode: "form", careerRecordMode: "edit", careerSelectedEmployeeId: "17",
      careerRecordVersion: 3, careerRecords: { [section]: { version: 3 } },
      civilStatusStep: 1, careerAdministrativeStep: 1, civilStatusPhase: "edit", careerAdministrativePhase: "edit",
      civilStatusDraft: { firstNameAr: "أمين", familyNameAr: "سعيد", firstNameLatin: "Amine", familyNameLatin: "Said", nin: "000000000000000001" },
      careerAdministrativeDraft: {} });
    const view = civil ? civilStatus : administrativeStatus;
    const controller = civil ? createCivilStatusController({ state, draw() {} }) : createAdministrativeStatusController({ state, draw() {} });
    const prefix = civil ? "civil-status" : "administrative-status";
    const html = view(state);
    assert.equal((html.match(/data-action="career-print-request"/gu) || []).length, 1);
    const form = html.match(new RegExp(`<form id="${prefix}-form"[\\s\\S]*?<\\/form>`))?.[0];
    assert.ok(form, "Print belongs inside the form action row");
    assert.match(form, new RegExp(`<div class="button-row">[^]*data-action="${prefix}-next"[^]*data-action="${prefix}-close"[^]*data-action="career-print-request"`));
    assert.match(form, /type="button" class="button button--print" data-action="career-print-request"/u,
      "Print uses its distinct style and cannot submit the form");
    controller.next();
    assert.equal(state[civil ? "civilStatusStep" : "careerAdministrativeStep"], 2);
    assert.doesNotMatch(view(state), /data-action="career-print-request"/u);
    controller.back();
    assert.match(view(state), /data-action="career-print-request"/u);
  }
});

test("confirmation warns about sensitive saved values in all languages and errors stay generic", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const exportModal = careerExportConfirmation(base({ lang, careerExportAction: "export" }));
    const printModal = careerExportConfirmation(base({ lang, careerExportAction: "print" }));
    assert.match(exportModal, /role="dialog"/u);
    assert.match(exportModal, /career-export-cancel/u);
    assert.doesNotMatch(exportModal, /500/u);
    assert.match(printModal, /career-export-confirm/u);
    assert.match(printModal, /career-export-cancel/u);
    assert.match(careerExportErrorView(base({ lang, careerExportError: "careerExportTooLarge" })), /role="alert"/u);
  }
  assert.equal(careerExportConfirmation(base({ presentationMode: true, careerExportAction: "print" })), "");
});
