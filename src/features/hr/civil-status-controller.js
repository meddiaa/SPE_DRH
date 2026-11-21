import { hasPermission } from "../../app/access.js";
import { civilStatusFields, civilStatusGroups } from "./civil-status-fields.js";
import { createCareerFormController } from "./career-form-controller.js";
import { deriveCareerForm } from "./career-calculations.js";
import { resolveCivilStatusField, normalizeCivilStatusDraft } from "./civil-status-rules.js";
import { isValidCareerField, isValidNin } from "./career-field-validation.js";
import { lookupCivilRegistry } from "./career-record-api.js";

export const careerSectionPages = new Set([
  "careerCivilStatus", "careerInitialSituation", "careerCurrentSituation"
]);

export const civilRegistryLegacyGeography = Object.freeze(["birthWilaya", "birthDaira", "birthCommune"]);
const communeCode = "birthRegistryCommuneCode";
const requiredIdentityFields = ["nin", "firstNameAr", "familyNameAr", "firstNameLatin", "familyNameLatin", "birthDate"];
const registryFields = civilStatusFields.filter(field => requiredIdentityFields.includes(field.name) ||
  ["birthPlace", "birthDateEstimated", "fatherFirstNameAr", "motherFirstNameAr", "motherFamilyNameAr", communeCode].includes(field.name));
const steps = civilStatusGroups.filter(group => group.id !== "code");
const registrySteps = steps.map(group => group.id === "birth" ? { ...group, fields: [...group.fields, communeCode] } : group);

export const civilRegistryRequired = state => !state.presentationMode && state.careerWorkbookContext?.civilRegistryRequired === true;

export function civilRegistryFieldLocked(state, name) {
  if (!civilRegistryRequired(state)) return false;
  if (name === "nin" && Number(state.careerRecordVersion) > 0) return true;
  return name === communeCode || (name !== "nin" && requiredIdentityFields.includes(name)) ||
    state.civilStatusRegistry?.fields?.includes(name) === true;
}

export function createCivilStatusController({ state, draw, now }) {
  let pending = null;
  let verification = null;
  const canVerify = () => civilRegistryRequired(state) && state.signedIn && state.role === "hr" &&
    state.page === "careerCivilStatus" && state.careerSectionMode === "form" &&
    ["create", "edit"].includes(state.careerRecordMode) && hasPermission(state, "employees.manage");
  const onIdentification = () => canVerify() && state.civilStatusPhase === "edit" && state.civilStatusStep === 1;
  const ninInDraft = () => state.civilStatusDraft?.nin ?? "";
  const lookupContext = () => ({
    epoch: state.authEpoch, userId: state.user?.id, employeeId: state.careerSelectedEmployeeId,
    version: state.careerRecordVersion, formContext: state.careerWorkbookContext
  });
  const ownsContext = context => canVerify() && context.epoch === state.authEpoch && context.userId === state.user?.id &&
    context.employeeId === state.careerSelectedEmployeeId && context.version === state.careerRecordVersion &&
    context.formContext === state.careerWorkbookContext;
  const verifiedIdentity = () => verification && ownsContext(verification.context) ? verification.identity : null;
  const resolveField = (field, values) => resolveCivilStatusField(field, values,
    state.careerWorkbookContext?.formReferences, { requireCatalog: !state.presentationMode, registry: civilRegistryRequired(state) });

  function normalizeDraft(draft, change) {
    const values = normalizeCivilStatusDraft(draft, change);
    const savedNin = state.careerRecords?.civil?.data?.nin;
    return { ...values, ...(savedNin ? { nin: savedNin } : {}), ...verifiedIdentity() };
  }

  const formOptions = {
    state,
    draw,
    page: "careerCivilStatus",
    draftKey: "civilStatusDraft",
    phaseKey: "civilStatusPhase",
    errorKey: "civilStatusError",
    fieldErrorsKey: "civilStatusFieldErrors",
    stepKey: "civilStatusStep",
    derive: draft => deriveCareerForm(state, "careerCivilStatus", draft),
    resolveField,
    now
  };
  const manualForm = createCareerFormController({ ...formOptions, fields: civilStatusFields.filter(field => field.name !== communeCode),
    steps, normalizeDraft: normalizeCivilStatusDraft });
  const registryForm = createCareerFormController({ ...formOptions, fields: civilStatusFields, steps: registrySteps, normalizeDraft,
    resolveField: (field, values) => {
      const resolved = resolveField(field, values);
      return civilRegistryFieldLocked(state, field.name) ? { ...resolved, disabled: true } : resolved;
    }
  });
  const wizard = () => civilRegistryRequired(state) ? registryForm : manualForm;

  function cancelPendingLookup() {
    const request = pending;
    pending = null;
    request?.abort.abort();
  }

  function clearLookup() {
    cancelPendingLookup();
    verification = null;
    state.civilStatusRegistry = null;
  }

  function setLookupStatus(status, fields = state.civilStatusRegistry?.fields) {
    state.civilStatusRegistry = fields ? { status, fields } : { status };
    return state.civilStatusRegistry;
  }

  function requireRegistryLookup() {
    cancelPendingLookup();
    if (verification) verification.proof = null;
    setLookupStatus("required");
    state.civilStatusPhase = "edit";
    state.civilStatusStep = 1;
    registryForm.refreshComputed();
  }

  function updateField(name, value) {
    const registryNin = civilRegistryRequired(state) && name === "nin";
    const previousNin = ninInDraft();
    if (registryNin && value === previousNin) return;
    wizard().updateField(name, value);
    if (registryNin && ninInDraft() !== previousNin) clearLookup();
  }

  function capture(form) {
    if (!onIdentification()) {
      wizard().capture(form);
      return;
    }
    const control = form?.elements?.namedItem?.("nin") ?? form?.elements?.nin;
    if (typeof control?.value === "string") updateField("nin", control.value);
  }

  function lookupProof() {
    const identity = verifiedIdentity();
    return identity && Object.entries(identity).every(([name, value]) => state.civilStatusDraft?.[name] === value)
      ? verification.proof : null;
  }

  function checkedIdentity(identity, nin) {
    if (identity?.nin !== nin || requiredIdentityFields.some(name => !identity[name])) return null;
    const values = { [communeCode]: "" };
    for (const field of registryFields) {
      const value = identity[field.name];
      if (value === undefined || value === null || value === "") continue;
      if (!isValidCareerField(resolveField(field, identity), value, identity, { now: now?.() })) return null;
      values[field.name] = value;
    }
    return values;
  }

  async function lookupRegistry(form) {
    if (!onIdentification() || state.careerRecordBusy || !state.csrfToken || lookupProof()) return;
    capture(form);
    if (pending) return;
    const nin = ninInDraft();
    if (!isValidNin(nin)) {
      setLookupStatus("invalid");
      draw(true);
      return;
    }
    const request = { context: lookupContext(), draft: state.civilStatusDraft, abort: new AbortController() };
    pending = request;
    const pendingStatus = setLookupStatus("pending");
    draw();
    const ownsRequest = () => pending === request && onIdentification() && ownsContext(request.context) &&
      request.draft === state.civilStatusDraft && nin === ninInDraft();
    try {
      const result = await lookupCivilRegistry(nin, state.csrfToken, request.abort.signal);
      if (!ownsRequest()) return;
      const identity = result.ok && checkedIdentity(result.body?.identity, nin);
      const proof = result.body?.proof;
      if (identity && typeof proof === "string" && proof) {
        verification = { identity, proof, context: request.context };
        state.civilStatusDraft = { ...state.civilStatusDraft, ...identity };
        setLookupStatus("verified", Object.keys(identity));
        for (const name of Object.keys(identity)) delete state.civilStatusFieldErrors?.[name];
        if (!Object.keys(state.civilStatusFieldErrors ?? {}).length) state.civilStatusError = "";
        registryForm.refreshComputed();
        return;
      }
      const noMatch = result.status === 404 && result.body?.error === "CIVIL_REGISTRY_NOT_FOUND";
      setLookupStatus(noMatch ? "notFound" : "unavailable");
    } catch {
      if (ownsRequest()) setLookupStatus("unavailable");
    } finally {
      if (pending === request) {
        pending = null;
        if (state.civilStatusRegistry === pendingStatus) state.civilStatusRegistry = null;
        if (onIdentification() && ownsContext(request.context)) draw(true);
      }
    }
  }

  function next(form) {
    if (onIdentification()) {
      capture(form);
      if (pending) return;
      if (state.careerRecordMode === "create" && !lookupProof()) {
        if (!state.civilStatusRegistry) requireRegistryLookup();
        draw(true);
        return;
      }
    }
    wizard().next(form);
  }

  function validate(form) {
    if (canVerify() && !lookupProof()) {
      requireRegistryLookup();
      return false;
    }
    return wizard().validate(form);
  }

  function clear() {
    clearLookup();
    manualForm.clear();
  }

  return { updateField, capture, next, review: next, validate, clear, lookupRegistry, lookupProof, requireRegistryLookup,
    back: form => wizard().back(form), edit: step => wizard().edit(step),
    applyFieldErrors: names => wizard().applyFieldErrors(names), refreshComputed: () => wizard().refreshComputed() };
}
