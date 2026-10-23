export const accountRoles = Object.freeze(["employee", "hr", "admin"]);
export const accountPasswordPolicy = Object.freeze({ minLength: 10, maxLength: 128, generatedLength: 20 });
export const documentTemplateLimits = Object.freeze({ titleCharacters: 150, bodyCharacters: 12000, requestBytes: 64 * 1024 });

export function accountInputErrors(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return ["username", "password", "employeeId", "role"];
  if (typeof input.username !== "string" || !/^[a-z0-9][a-z0-9._@+-]{2,99}$/u.test(input.username)) errors.push("username");
  if (typeof input.password !== "string" || [...input.password].length < accountPasswordPolicy.minLength || input.password.length > accountPasswordPolicy.maxLength ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input.password)) errors.push("password");
  if (!accountRoles.includes(input.role)) errors.push("role");
  if (!Number.isSafeInteger(input.employeeId) || input.employeeId < 1 ||
      !Number.isSafeInteger(input.expectedCivilVersion) || input.expectedCivilVersion < 1) errors.push("employeeId");
  return errors;
}

export const documentTemplateFields = Object.freeze([
  "employeeName", "employeeGivenName", "employeeFamilyName", "employeeNumber", "birthDate", "birthPlace",
  "rank", "employmentStart", "employmentEnd", "installationDate", "appointmentDecisionNumber",
  "appointmentDecisionDate", "appointmentEffectiveDate", "outgoingNumber", "deliveryDate"
]);

export function templateFields(body) {
  return typeof body === "string" ? [...new Set([...body.matchAll(/\{\{([A-Za-z]+)\}\}/gu)].map(match => match[1]))] : [];
}

export function templateInputErrors(input) {
  const errors = [];
  if (!input || !["ar", "fr", "en"].includes(input.language)) errors.push("language");
  if (typeof input?.title !== "string" || !input.title.trim() || input.title !== input.title.trim() || input.title.length > documentTemplateLimits.titleCharacters ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(input.title)) errors.push("title");
  if (typeof input?.body !== "string" || !input.body.trim() || input.body.length > documentTemplateLimits.bodyCharacters ||
      /[\u0000-\u0008\u000b-\u001f\u007f\p{Cf}\p{Zl}\p{Zp}<>]/u.test(input.body) ||
      /[{}]/u.test(input.body.replace(/\{\{[A-Za-z]+\}\}/gu, "")) ||
      templateFields(input.body).some(key => !documentTemplateFields.includes(key))) errors.push("body");
  return errors;
}

export function fillDocumentText(template, values) {
  if (templateInputErrors(template).length) throw new Error("Invalid document template");
  const missing = templateFields(template.body).filter(key => !["outgoingNumber", "deliveryDate"].includes(key) &&
    (typeof values[key] !== "string" || !values[key].trim()));
  if (missing.length) return { missing };
  return { title: template.title, language: template.language,
    body: template.body.replace(/\{\{([A-Za-z]+)\}\}/gu, (_match, key) =>
      ["outgoingNumber", "deliveryDate"].includes(key) ? "................" : values[key]) };
}
