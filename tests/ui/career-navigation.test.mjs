import assert from "node:assert/strict";
import test from "node:test";
import { state as initialState } from "../../src/app/state.js";
import { navigation } from "../../src/ui/navigation.js";

function pageState(role, page = "dashboard", overrides = {}) {
  const permissions = role === "hr" ? ["employees.view", "employees.manage"] : ["employees.manage"];
  return { ...structuredClone(initialState), signedIn: true, role, page,
    user: { displayName: "Agent RH", permissions }, ...overrides };
}

test("RH can expand and collapse the career submenu with all three destinations", () => {
  const collapsed = navigation(pageState("hr"));
  assert.match(collapsed, /class="nav-link" data-action="toggle-career-menu" data-page="careers" aria-controls="career-submenu" aria-expanded="false"/u);
  assert.match(collapsed, /id="career-submenu"[^>]* hidden/u);
  assert.doesNotMatch(collapsed, /data-page="career(?:CivilStatus|InitialSituation|CurrentSituation)" aria-current="page"/u);
  for (const page of ["careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"]) {
    assert.match(collapsed, new RegExp(`data-action="navigate" data-page="${page}"`, "u"));
  }

  const expanded = navigation(pageState("hr", "dashboard", { careerMenuOpen: true }));
  assert.match(expanded, /data-action="toggle-career-menu" data-page="careers" aria-controls="career-submenu" aria-expanded="true"/u);
  assert.match(expanded, /id="career-submenu"(?![^>]* hidden)/u);
});

test("the current career destination is selected only for its own route", () => {
  const current = navigation(pageState("hr", "careerCurrentSituation", { careerMenuOpen: true }));
  const active = [...current.matchAll(/data-page="([^"]+)" aria-current="page"/gu)].map(match => match[1]);
  assert.deepEqual(active, ["careerCurrentSituation"]);
  assert.match(current, /class="nav-link is-section-active" data-action="toggle-career-menu" data-page="careers"/u);

  const directory = navigation(pageState("hr", "careers"));
  assert.doesNotMatch(directory, /data-page="careerCurrentSituation" aria-current="page"/u);
  assert.match(directory, /class="nav-link is-section-active" data-action="toggle-career-menu" data-page="careers"/u);
});

test("career submenu titles are translated in French, English, and Arabic", () => {
  const translations = [
    ["fr", "État civil", "Situation administrative au premier recrutement", "Situation administrative actuelle"],
    ["en", "Civil status", "Administrative status at initial recruitment", "Current administrative status"],
    ["ar", "الحالة المدنية", "الوضعية الإدارية عند أول توظيف", "الوضعية الإدارية الحالية"]
  ];
  for (const [lang, ...labels] of translations) {
    const html = navigation(pageState("hr", "dashboard", { lang, careerMenuOpen: true }));
    for (const label of labels) assert.ok(html.includes(label), `${lang} navigation should include ${label}`);
  }
});

test("career navigation remains hidden outside HR and for signed-in HR without employees.manage", () => {
  for (const state of [
    pageState("hr", "dashboard", { user: { permissions: ["employees.view"] } }),
    pageState("employee", "dashboard", { user: { permissions: ["employees.manage"] } }),
    pageState("admin", "dashboard", { user: { permissions: ["employees.manage"] } })
  ]) {
    const html = navigation(state);
    assert.doesNotMatch(html, /career-submenu|toggle-career-menu|data-page="career(?:CivilStatus|InitialSituation|CurrentSituation)"/u);
  }
});
