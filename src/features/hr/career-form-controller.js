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

  function setError(fieldsForStep, values, preserve = []) {
    const missing = fieldsForStep.some(name => resolveField(fieldsByName.get(name), values).required && !values[name]);
    const invalidFields = fieldsForStep.filter(name => {
      const field = resolveField(fieldsByName.get(name), values);
      return (!values[name] && field.required) || (values[name] && !isValidCareerField(field, values[name], values,
        { now: now(), minDate: minDate() }));
    });
    const fieldErrors = { ...(state[fieldErrorsKey] ?? {}) };
    for (const name of fieldsForStep) delete fieldErrors[name];
    Object.assign(fieldErrors, Object.fromEntries(invalidFields.map(name => [name, "careerFormCheckField"])));
    for (const name of preserve) {
      if (fieldsForStep.includes(name)) fieldErrors[name] = "careerFormCheckField";
    }
    state[fieldErrorsKey] = fieldErrors;
    state[errorKey] = missing ? "civilStatusRequired" : invalidFields.length ? "civilStatusInvalid" :
      Object.keys(fieldErrors).length ? state[errorKey] || "civilStatusInvalid" : "";
    return !missing && !invalidFields.length && !preserve.some(name => fieldsForStep.includes(name));
  }

  function clearInvalidValues(draft) {
    let cleaned = { ...draft };
    for (const name of Object.keys(state[fieldErrorsKey] ?? {})) {
      if (!fieldsByName.has(name)) continue;
      const previousValue = cleaned[name];
      cleaned[name] = "";
      cleaned = normalizeDraft(cleaned, { name, previousValue });
    }
    return calculate(cleaned);
  }

  function validate(form) {
    if (!canUse()) return false;
    if (state[phaseKey] === "edit") capture(form);
    const values = Object.fromEntries(editableFields.map(field => [field.name, String(state[draftKey]?.[field.name] ?? "")]));
    setError(editableFields.map(field => field.name), values);
    const errorsToPreserve = editableFields.map(field => field.name).filter(name => state[fieldErrorsKey]?.[name]);
    const errorBeforeClear = state[errorKey];
    state[draftKey] = clearInvalidValues(state[draftKey] ?? {});
    const cleanedValues = Object.fromEntries(editableFields.map(field => [field.name, String(state[draftKey]?.[field.name] ?? "")]));
    const valid = setError(editableFields.map(field => field.name), cleanedValues, errorsToPreserve);
    if (!valid && errorBeforeClear === "civilStatusInvalid") state[errorKey] = errorBeforeClear;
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
    setError(stepFields, normalizeDraft({ ...draft, ...submitted }));
    const errorsToPreserve = stepFields.filter(name => state[fieldErrorsKey]?.[name]);
    const errorBeforeClear = state[errorKey];
    state[draftKey] = Object.fromEntries(editableFields
      .filter(field => Object.hasOwn(draft, field.name) || stepFields.includes(field.name))
      .map(field => {
        const value = submitted[field.name] ?? String(draft[field.name] ?? "");
        return [field.name, value.slice(0, (field.maxLength ?? 120) + 1)];
      }));
    state[draftKey] = clearInvalidValues(state[draftKey]);
    const stepIsValid = setError(stepFields, state[draftKey], errorsToPreserve);
    if (!stepIsValid && errorBeforeClear === "civilStatusInvalid") state[errorKey] = errorBeforeClear;
    if (stepIsValid) {
      if (step === configuredSteps.length) {
        const allValues = Object.fromEntries(editableFields.map(field => [field.name, String(state[draftKey][field.name] ?? "")]));
        if (!setError(editableFields.map(field => field.name), allValues)) {
          const errorsToPreserve = editableFields.map(field => field.name).filter(name => state[fieldErrorsKey]?.[name]);
          const errorBeforeClear = state[errorKey];
          state[draftKey] = clearInvalidValues(state[draftKey]);
          const validAfterClear = setError(editableFields.map(field => field.name), state[draftKey], errorsToPreserve);
          if (!validAfterClear && errorBeforeClear === "civilStatusInvalid") state[errorKey] = errorBeforeClear;
          const invalidStep = configuredSteps.findIndex(names => names.some(name => Object.hasOwn(state[fieldErrorsKey], name)));
          if (invalidStep >= 0) state[stepKey] = invalidStep + 1;
        } else state[phaseKey] = "review";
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
    if (!field || typeof value !== "string") return;
    if (resolveField(field, state[draftKey]).disabled) return;
    const boundedValue = value.slice(0, (field.maxLength ?? 120) + 1);
    state[draftKey] = calculate({ ...(state[draftKey] ?? {}), [name]: boundedValue }, { name, previousValue: state[draftKey]?.[name] });
    if (state[fieldErrorsKey]?.[name] && boundedValue && isValidCareerField(resolveField(field, state[draftKey]), boundedValue, state[draftKey],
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

  function capture(form) {
    if (!canUse() || state[phaseKey] !== "edit") return;
    if (!form?.elements) return;
    for (const name of configuredSteps[currentStep() - 1]) {
      const value = readValue(form, name);
      if (value === undefined) {
        if (form !== undefined) updateField(name, "");
        continue;
      }
      const field = fieldsByName.get(name);
      const normalized = field.validationRule ? value : value.trim();
      updateField(name, normalized.length > (field.maxLength ?? 120) + 1
        ? normalized.slice(0, (field.maxLength ?? 120) + 1)
        : normalized);
    }
  }

  function applyFieldErrors(names) {
    if (!canUse() || !Array.isArray(names)) return false;
    const invalidNames = [...new Set(names)].filter(name => fieldsByName.has(name));
    if (!invalidNames.length) return false;
    state[fieldErrorsKey] = Object.fromEntries(invalidNames.map(name => [name, "careerFormCheckField"]));
    state[errorKey] = "civilStatusInvalid";
    const previousDraft = { ...(state[draftKey] ?? {}) };
    state[draftKey] = clearInvalidValues(previousDraft);
    for (const field of editableFields) {
      if (previousDraft[field.name] && !state[draftKey][field.name] && !invalidNames.includes(field.name) &&
        resolveField(field, state[draftKey]).required) {
        state[fieldErrorsKey][field.name] = "careerFormCheckField";
      }
    }
    const invalidStep = configuredSteps.findIndex(step => step.some(name => Object.hasOwn(state[fieldErrorsKey], name)));
    if (invalidStep >= 0) state[stepKey] = invalidStep + 1;
    state[phaseKey] = "edit";
    return true;
  }

  function back(form) {
    if (!canUse()) return;
    capture(form);
    if (state[phaseKey] === "review") {
      state[phaseKey] = "edit";
      state[stepKey] = configuredSteps.length;
      draw(true);
      return;
    }
    const step = currentStep();
    if (step > 1) {
      state[stepKey] = step - 1;
      draw(true);
    }
  }

  function edit(step = 1) {
    if (!canUse() || state[phaseKey] !== "review" || !Number.isInteger(step) || step < 1 || step > configuredSteps.length) return;
    state[phaseKey] = "edit";
    state[stepKey] = step;
    draw(true);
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

  return { updateField, capture, next, review: next, validate, applyFieldErrors, back, edit, clear, refreshComputed };
}
