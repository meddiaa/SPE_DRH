import { h } from "../../ui/components.js";
import { t } from "../../shared/i18n.js";

export function careerSelectOptions(state, field, value) {
  const lang = ["fr", "en", "ar"].includes(state.lang) ? state.lang : "fr";
  return `<option value="">${h(t(lang, "careerFormChoose"))}</option>${field.options.map(option =>
    `<option value="${h(option.value)}"${option.value === value ? " selected" : ""}>${h(option.label[lang])}</option>`).join("")}`;
}
