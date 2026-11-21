import { birthDairaOptions, birthCommuneOptions } from "../../shared/algeria-geography.js";
import { resolveFormReferenceField } from "./form-reference-fields.js";

export const isSingleMaritalStatus = status => status === "أعزب" || status === "عزباء";

export function resolveCivilStatusField(field, values = {}, catalog, { requireCatalog = false, registry = false } = {}) {
  if (registry && ["birthWilaya", "birthDaira", "birthCommune"].includes(field.name)) {
    return { ...field, required: false, disabled: true, options: undefined };
  }
  field = resolveFormReferenceField(field, catalog, values, { requireCatalog });
  if (field.referenceUnavailable) return field;
  if (!catalog && !requireCatalog && field.name === "birthDaira") return { ...field, options: birthDairaOptions(values.birthWilaya), disabled: !values.birthWilaya };
  if (!catalog && !requireCatalog && field.name === "birthCommune") return { ...field, options: birthCommuneOptions(values.birthWilaya, values.birthDaira),
    disabled: !values.birthWilaya || !values.birthDaira };
  if (field.name === "childrenCount" && isSingleMaritalStatus(values.maritalStatus)) return { ...field, required: false, disabled: true };
  return field;
}

export function normalizeCivilStatusDraft(draft, change = {}) {
  const values = { ...draft };
  if (change.name === "birthWilaya" && change.previousValue !== values.birthWilaya) {
    values.birthDaira = "";
    values.birthCommune = "";
  } else if (change.name === "birthDaira" && change.previousValue !== values.birthDaira) values.birthCommune = "";
  if (isSingleMaritalStatus(values.maritalStatus)) values.childrenCount = "0";
  return values;
}
