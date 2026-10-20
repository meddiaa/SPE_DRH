import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { navigation } from "../../src/ui/navigation.js";
import { t } from "../../src/shared/i18n.js";
import { hrDashboard } from "../../src/features/hr/views.js";

function pageState(role, page = "dashboard", overrides = {}) {
  const permissions = role === "hr" ? ["employees.view", "employees.manage"] : ["employees.manage"];
  return { ...structuredClone(initialState), signedIn: true, role, page,
    user: { displayName: "Agent RH", permissions }, ...overrides };
}

test("HR has independent administrative status and career progression menus", () => {
  const collapsed = navigation(pageState("hr"));
  assert.match(collapsed, /data-action="toggle-career-menu" data-page="careers" aria-controls="career-submenu" aria-expanded="false"/u);
  assert.match(collapsed, /data-action="toggle-career-progression-menu" data-page="careerProgressionMenu" aria-controls="career-progression-submenu" aria-expanded="false"/u);
  assert.match(collapsed, /id="career-submenu"[^>]* hidden/u);
  assert.match(collapsed, /id="career-progression-submenu"[^>]* hidden/u);

  const management = navigation(pageState("hr", "dashboard", { careerMenuOpen: true }));
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    assert.match(management, new RegExp(`data-action="navigate" data-page="${page}"`, "u"));
  }
  for (const page of ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory", "careerTermination", "careerSpecialCases", "careerTraining", "careerQualification", "careerTerminationReasons"]) {
    assert.doesNotMatch(management, new RegExp(`data-action="navigate" data-page="${page}"`, "u"));
  }
  assert.match(management, /id="career-submenu"(?![^>]* hidden)/u);
  assert.doesNotMatch(management, /career-progression-submenu|toggle-career-progression-menu/u);

  const progression = navigation(pageState("hr", "dashboard", { careerProgressionMenuOpen: true }));
  for (const page of ["careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory", "careerTermination", "careerSpecialCases", "careerTraining", "careerQualification", "careerTerminationReasons"]) {
    assert.match(progression, new RegExp(`data-action="navigate" data-page="${page}"`, "u"));
  }
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    assert.doesNotMatch(progression, new RegExp(`data-action="navigate" data-page="${page}"`, "u"));
  }
  assert.match(progression, /id="career-progression-submenu"(?![^>]* hidden)/u);
  assert.doesNotMatch(progression, /id="career-submenu"|toggle-career-menu/u);
});

test("the current career destination is selected only within its own menu", () => {
  const current = navigation(pageState("hr", "careerCurrentSituation", { careerMenuOpen: true }));
  const active = [...current.matchAll(/data-page="([^"]+)" aria-current="page"/gu)].map(match => match[1]);
  assert.deepEqual(active, ["careerCurrentSituation"]);
  assert.match(current, /class="nav-link is-section-active" data-action="toggle-career-menu" data-page="careers"/u);

  const history = navigation(pageState("hr", "careerRankHistory", { careerProgressionMenuOpen: true }));
  assert.match(history, /data-page="careerRankHistory" aria-current="page"/u);
  assert.match(history, /class="nav-link is-section-active" data-action="toggle-career-progression-menu" data-page="careerProgressionMenu"/u);
  assert.doesNotMatch(history, /data-page="careerCurrentSituation" aria-current="page"/u);
});

test("both career menus use translated group and page labels in all languages", () => {
  for (const lang of ["fr", "en", "ar"]) {
    const management = navigation(pageState("hr", "dashboard", { lang, careerMenuOpen: true }));
    for (const key of ["careerManagementGroup", "careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
      assert.ok(management.includes(t(lang, key)), `${lang} administrative menu should include ${key}`);
    }
    const progression = navigation(pageState("hr", "dashboard", { lang, careerProgressionMenuOpen: true }));
    for (const key of ["careerProgressionMenu", "careerHistoryGroup", "careerSupplementGroup", "careerRankHistory", "careerSeniorPositionHistory", "careerSeniorFunctionHistory", "careerTermination", "careerSpecialCases", "careerTraining", "careerQualification", "careerTerminationReasons"]) {
      assert.ok(progression.includes(t(lang, key)), `${lang} progression menu should include ${key}`);
    }
  }
});

test("the focused career menu has a localized HR navigation return control", () => {
  for (const [lang, expected] of [["fr", "Navigation RH"], ["en", "HR navigation"], ["ar", "قائمة الموارد البشرية"]]) {
    const html = navigation(pageState("hr", "careerCivilStatus", { lang, careerMenuOpen: true }));
    assert.ok(html.includes(expected));
    assert.doesNotMatch(html, /Back to main menu|Retour au menu principal/u);
  }
});

test("the Arabic workspace and sidebar titles use the requested labels", () => {
  assert.equal(t("ar", "personalWorkspace"), "معلومات شخصية");
  assert.equal(t("ar", "hrWorkspace"), "بوابة تسيير الموارد البشرية");
  assert.equal(t("ar", "hrWorkspaceTitle"), "فوائد الموارد البشرية");
  const state = pageState("hr", "dashboard", { lang: "ar", requests: [],
    user: { permissions: ["requests.view"] } });
  assert.ok(hrDashboard(state).includes("<h1>فوائد الموارد البشرية</h1>"));
});

test("career navigation remains hidden outside HR and for HR without employees.manage", () => {
  for (const state of [
    pageState("hr", "dashboard", { user: { permissions: ["employees.view"] } }),
    pageState("employee", "dashboard", { user: { permissions: ["employees.manage"] } }),
    pageState("admin", "dashboard", { user: { permissions: ["employees.manage"] } })
  ]) {
    const html = navigation(state);
    assert.doesNotMatch(html, /career-submenu|career-progression-submenu|toggle-career-menu|toggle-career-progression-menu|data-page="career(?:CivilStatus|InitialSituation|CurrentSituation)"/u);
  }
});
