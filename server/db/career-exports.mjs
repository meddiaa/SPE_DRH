import { listCareerRecords, getCareerRecords } from "./career-records.mjs";
import { buildCareerRegisterXlsx } from "../lib/career-xlsx.mjs";
import { renderCareerDossierHtml } from "../lib/career-print.mjs";
import { careerRegisterColumns } from "../../src/features/hr/career-register-fields.js";
import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { administrativeStatusForms } from "../../src/features/hr/administrative-status-fields.js";
import { normalizeWorkbookOption } from "../../src/features/hr/career-workbook-logic.js";
import { getActiveFormReferenceCatalog, getFormReferenceCatalogById } from "./form-references.mjs";
import { resolveFormReferenceField, isFormReferenceField } from "../../src/features/hr/form-reference-fields.js";

const pages = Object.freeze({ civil: "careerCivilStatus", initial: "careerInitialSituation", current: "careerCurrentSituation" });

export function exportCareerRegister(pool, args, protection) {
  const page = Object.hasOwn(pages, args.section) ? pages[args.section] : null;
  if (!page || !["fr", "en", "ar"].includes(args.lang)) return { status: 400, error: "Invalid export" };
  const columns = careerRegisterColumns[page];
  const fields = args.section === "civil" ? civilStatusFields : administrativeStatusForms[page].fields;
  return listCareerRecords(pool, args, protection, { lang: args.lang, render: async (employees, { db, rows: savedRows }) => {
    const catalogs = new Map();
    const rows = [];
    for (const [index, employee] of employees.entries()) {
      const id = savedRows[index].form_reference_version_id ?? null;
      if (!catalogs.has(id)) catalogs.set(id, id ? await getFormReferenceCatalogById(db, id) : await getActiveFormReferenceCatalog(db));
      const catalog = catalogs.get(id);
      if (!catalog) throw new Error("Form references unavailable");
      rows.push(Object.fromEntries(columns.map(column => {
        const raw = employee[column.property];
        const baseField = fields.find(item => item.name === column.fieldKey);
        const field = baseField && isFormReferenceField(baseField)
          ? resolveFormReferenceField(baseField, catalog, employee, { requireCatalog: true }) : baseField;
        const option = field?.options?.find(item => normalizeWorkbookOption(item.value) === normalizeWorkbookOption(raw ?? ""));
        return [column.property, option?.label?.[args.lang] ?? raw ?? ""];
      })));
    }
    return buildCareerRegisterXlsx({ section: args.section, lang: args.lang, columns, rows });
  } });
}

export function printCareerDossier(pool, args, protection) {
  if (!["fr", "en", "ar"].includes(args.lang)) return { status: 400, error: "Invalid language" };
  return getCareerRecords(pool, args, protection, { lang: args.lang,
    render: dossier => renderCareerDossierHtml({ ...dossier, lang: args.lang, stylesheetHref: args.stylesheetHref }) });
}
