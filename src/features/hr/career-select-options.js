import { h } from "../../ui/components.js";
import { t } from "../../shared/i18n.js";
import { normalizeWorkbookOption } from "./career-workbook-logic.js";

export function careerSelectOptions(state, field, value) {
  const lang = ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
  const selectedValue = normalizeWorkbookOption(value ?? "");
  return `<option value="">${h(t(lang, "careerFormChoose"))}</option>${field.options.map(option =>
    `<option value="${h(option.value)}"${normalizeWorkbookOption(option.value) === selectedValue ? " selected" : ""}>${h(option.label[lang])}</option>`).join("")}`;
}
