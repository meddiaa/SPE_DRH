import { hasPermission } from "../../app/access.js";
import { isValidCareerField } from "./career-field-validation.js";

function readValue(form, name) {
  const control = form?.elements?.namedItem?.(name) ?? form?.elements?.[name];
  return typeof control?.value === "string" ? control.value : undefined;
}

// In-memory form preview only. This controller never persists drafts or calls a server.
export function createCareerFormController({ state, draw, page, fields, steps, draftKey, phaseKey, errorKey,
  fieldErrorsKey = `${errorKey}Fields`, stepKey, derive, resolveField = field => field, normalizeDraft = draft => draft,
  now = () => new Date(), minDate = () => undefined }) {
  const editableFields = fields.filter(field => !field.readonly && !field.disabled);
  const fieldsByName = new Map(editableFields.map(field => [field.name, field]));
  const configuredSteps = steps.map(step => step.fields.filter(name => fieldsByName.has(name)));
  const canUse = () => state.signedIn && state.role === "hr" && state.page === page &&
    (state.careerSectionMode === undefined || state.careerSectionMode === "form") &&
    hasPermission(state, "employees.manage");
  const clearErrors = () => { state[errorKey] = ""; state[fieldErrorsKey] = {}; };
  function calculate(draft, change) {
    const safeDraft = normalizeDraft(Object.fromEntries(editableFields.filter(field => Object.hasOwn(draft, field.name))
      // Retain one excess character so invalid values cannot become valid by truncation.
      .map(field => [field.name, String(draft[field.name] ?? "").slice(0, (field.maxLength ?? 120) + 1)])), change);
    if (!derive) return safeDraft;
    const result = derive(safeDraft);
    for (const field of fields.filter(field => field.readonly || field.disabled)) {
      const value = result?.[field.name];
      if (["string", "number"].includes(typeof value)) safeDraft[field.name] = String(value).slice(0, field.maxLength ?? 120);
    }
    return safeDraft;
  }
  const currentStep = () => Number.isInteger(state[stepKey]) && state[stepKey] >= 1 && state[stepKey] <= configuredSteps.length
    ? state[stepKey]
    : 1;

  function setError(fieldsForStep, values) {
    const missing = fieldsForStep.some(name => resolveField(fieldsByName.get(name), values).required && !values[name]);
    const invalidFields = fieldsForStep.filter(name => {
      const field = resolveField(fieldsByName.get(name), values);
      return (!values[name] && field.required) || (values[name] && !isValidCareerField(field, values[name], values,
        { now: now(), minDate: minDate() }));
    });
    state[fieldErrorsKey] = Object.fromEntries(invalidFields.map(name => [name, "careerFormCheckField"]));
    state[errorKey] = missing ? "civilStatusRequired" : invalidFields.length ? "civilStatusInvalid" : "";
    return !state[errorKey];
  }

  function validate() {
    if (!canUse()) return false;
    const values = Object.fromEntries(editableFields.map(field => [field.name, String(state[draftKey]?.[field.name] ?? "")]));
    const valid = setError(editableFields.map(field => field.name), values);
    if (!valid) {
      const invalidStep = configuredSteps.findIndex(names => names.some(name => Object.hasOwn(state[fieldErrorsKey], name)));
      if (invalidStep >= 0) state[stepKey] = invalidStep + 1;
      state[phaseKey] = "edit";
    }
    return valid;
  }

  function next(form) {
    if (!canUse() || state[phaseKey] !== "edit") return;
    const step = currentStep();
    state[stepKey] = step;
    const stepFields = configuredSteps[step - 1];
    const draft = { ...(state[draftKey] ?? {}) };
    const submitted = {};
    for (const name of stepFields) {
      const value = readValue(form, name);
      submitted[name] = value === undefined ? String(draft[name] ?? "") :
        fieldsByName.get(name).validationRule ? value : value.trim();
    }
    const stepIsValid = setError(stepFields, normalizeDraft({ ...draft, ...submitted }));
    state[draftKey] = Object.fromEntries(editableFields
      .filter(field => Object.hasOwn(draft, field.name) || stepFields.includes(field.name))
      .map(field => {
        const value = submitted[field.name] ?? String(draft[field.name] ?? "");
        return [field.name, value.slice(0, (field.maxLength ?? 120) + 1)];
      }));
    state[draftKey] = calculate(state[draftKey]);
    if (stepIsValid) {
      if (step === configuredSteps.length) {
        const allValues = Object.fromEntries(editableFields.map(field => [field.name, String(state[draftKey][field.name] ?? "")]));
        if (setError(editableFields.map(field => field.name), allValues)) state[phaseKey] = "review";
        else {
          const invalidStep = configuredSteps.findIndex(names => names.some(name => Object.hasOwn(state[fieldErrorsKey], name)));
          if (invalidStep >= 0) state[stepKey] = invalidStep + 1;
        }
      } else {
        state[stepKey] = step + 1;
      }
    }
    draw(true);
  }

  function updateField(name, value) {
    if (!canUse() || state[phaseKey] !== "edit") return;
    if (!configuredSteps[currentStep() - 1].includes(name)) return;
    const field = fieldsByName.get(name);
    if (!field || typeof value !== "string" || value.length > (field.maxLength ?? 120) + 1) return;
    if (resolveField(field, state[draftKey]).disabled) return;
    state[draftKey] = calculate({ ...(state[draftKey] ?? {}), [name]: value }, { name, previousValue: state[draftKey]?.[name] });
    if (state[fieldErrorsKey]?.[name] && value && isValidCareerField(resolveField(field, state[draftKey]), value, state[draftKey],
      { now: now(), minDate: minDate() })) {
      delete state[fieldErrorsKey][name];
    }
    for (const errorName of Object.keys(state[fieldErrorsKey] ?? {})) {
      const errorField = fieldsByName.get(errorName);
      if (errorField && resolveField(errorField, state[draftKey]).disabled &&
        !resolveField(errorField, state[draftKey]).required) delete state[fieldErrorsKey][errorName];
    }
    if (!Object.keys(state[fieldErrorsKey] ?? {}).length) state[errorKey] = "";
  }

  function back() {
    if (!canUse()) return;
    if (state[phaseKey] === "review") {
      state[phaseKey] = "edit";
      state[stepKey] = configuredSteps.length;
      clearErrors();
      draw(true);
      return;
    }
    const step = currentStep();
    if (step > 1) {
      state[stepKey] = step - 1;
      clearErrors();
      draw(true);
    }
  }

  function edit(step = 1) {
    if (!canUse() || state[phaseKey] !== "review" || !Number.isInteger(step) || step < 1 || step > configuredSteps.length) return;
    state[phaseKey] = "edit";
    state[stepKey] = step;
    clearErrors();
    draw(true);
  }

  function inspectStep(step) {
    if (!canUse() || state.careerInspectionMode !== true || !Number.isInteger(step) || step < 1 || step > configuredSteps.length) return;
    state[phaseKey] = "edit";
    state[stepKey] = step;
    clearErrors();
    draw(true);
  }

  function resetInspection() {
    if (!canUse()) return;
    state[phaseKey] = "edit";
    state[stepKey] = 1;
    clearErrors();
    state[draftKey] = calculate(state[draftKey] ?? {});
  }

  function clear() {
    state[draftKey] = {};
    state[phaseKey] = "edit";
    clearErrors();
    state[stepKey] = 1;
  }

  function refreshComputed() {
    if (canUse()) state[draftKey] = calculate(state[draftKey] ?? {});
  }

  return { updateField, next, review: next, validate, back, edit, inspectStep, resetInspection, clear, refreshComputed };
}
