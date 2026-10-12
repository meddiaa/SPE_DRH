const catalogForField = Object.freeze({
  gender: "gender",
  maritalStatus: "maritalStatus",
  birthDateEstimated: "yesNo",
  administrativeStatus: "administrativeStatus",
  employmentRelationship: "employmentRelationship",
  gradeStep: "gradeStep"
});

export function isFormReferenceField(field) {
  return field?.name === "birthWilaya" || field?.name === "birthDaira" || field?.name === "birthCommune" ||
    Object.hasOwn(catalogForField, field?.name);
}

export function resolveFormReferenceField(field, catalog, values = {}, { requireCatalog = false } = {}) {
  if (!isFormReferenceField(field)) return field;
  let options;
  if (field.name === "birthWilaya") options = catalog?.geography?.wilayas;
  else if (field.name === "birthDaira") options = catalog?.geography?.dairasByWilaya?.[values.birthWilaya];
  else if (field.name === "birthCommune") options = catalog?.geography?.communesByWilayaAndDaira?.[values.birthWilaya]?.[values.birthDaira];
  else options = catalog?.options?.[catalogForField[field.name]];

  if (!Array.isArray(options)) {
    return requireCatalog ? { ...field, options: [], disabled: true, referenceUnavailable: true } : field;
  }
  return { ...field, options, disabled: Boolean(field.disabled) ||
    (field.name === "birthDaira" ? !values.birthWilaya : field.name === "birthCommune" ? !values.birthWilaya || !values.birthDaira : false) };
}
