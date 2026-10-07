// Pure validation shared by career forms. No draft values are logged or retained here.
const nameCharacters = /^(?=.*\p{L})[\p{L}\p{M} '\u2019-]+$/u;
const nameScripts = Object.freeze({
  Arabic: /^[\p{Script_Extensions=Arabic} '\u2019-]+$/u,
  Latin: /^[\p{Script_Extensions=Latin} '\u2019-]+$/u
});

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidNin(value) {
  return typeof value === "string" && /^[0-9]{18}$/u.test(value);
}

export function isValidCareerField(field, value, values = {}) {
  if (typeof value !== "string" || value.length > (field.maxLength ?? 120)) return false;
  if (field.options && !field.options.some(option => option.value === value)) return false;
  if (field.type === "date" && !validDate(value)) return false;
  if (field.type === "number" && (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)))) return false;
  if (field.nameScript) {
    const normalized = value.normalize("NFC");
    if (!Object.hasOwn(nameScripts, field.nameScript) || !nameCharacters.test(normalized) ||
      !nameScripts[field.nameScript].test(normalized)) return false;
  }
  if (field.validationRule === "nin") return isValidNin(value);
  if (field.validationRule === "phone") return /^0[567][0-9]{8}$/u.test(value);
  if (field.validationRule === "socialSecurityNumber") {
    return /^[0-9]{14}$/u.test(value) && typeof values.birthDate === "string" &&
      validDate(values.birthDate) && value.startsWith(values.birthDate.slice(2, 4));
  }
  return field.validationRule === undefined;
}
