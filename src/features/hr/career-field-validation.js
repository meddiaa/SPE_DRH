// Pure validation shared by career forms. No draft values are logged or retained here.
import { isValidCareerDate } from "../../shared/career-dates.js";
const nameCharacters = /^(?=.*\p{L})[\p{L}\p{M} '\u2019-]+$/u;
const unsafeFreeText = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u;
const nameScripts = Object.freeze({
  Arabic: /^[\p{Script_Extensions=Arabic} '\u2019-]+$/u,
  Latin: /^[\p{Script_Extensions=Latin} '\u2019-]+$/u
});

export function isValidNin(value) {
  return typeof value === "string" && /^[0-9]{18}$/u.test(value);
}

export function isValidCareerField(field, value, values = {}, { now = new Date(), minDate } = {}) {
  if (typeof value !== "string" || value.length > (field.maxLength ?? 120)) return false;
  const textForSafetyCheck = field.validationRule ? value : value.normalize("NFC").trim();
  if (["text", "textarea", "tel"].includes(field.type) && unsafeFreeText.test(textForSafetyCheck)) return false;
  if (field.options && !field.options.some(option => option.value === value)) return false;
  if (field.type === "date" && !isValidCareerDate(value, now, minDate)) return false;
  if (field.type === "number" && (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)))) return false;
  if (field.nameScript) {
    const normalized = value.normalize("NFC");
    if (!Object.hasOwn(nameScripts, field.nameScript) || !nameCharacters.test(normalized) ||
      !nameScripts[field.nameScript].test(normalized)) return false;
  }
  if (field.validationRule === "nin") return isValidNin(value);
  if (field.validationRule === "birthRegistryCommuneCode") return /^[0-9]{1,5}$/u.test(value);
  if (field.validationRule === "phone") return /^0[567][0-9]{8}$/u.test(value);
  if (field.validationRule === "socialSecurityNumber") {
    return /^[0-9]{14}$/u.test(value) && typeof values.birthDate === "string" &&
      isValidCareerDate(values.birthDate, now) && value.startsWith(values.birthDate.slice(2, 4));
  }
  return field.validationRule === undefined;
}
