const LANGUAGES = ["fr", "en", "ar"];

const validName = name => typeof name === "string" && name === name.trim() &&
  [...name].length >= 3 && [...name].length <= 120 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(name);

export const validLocalizedNames = names => names && typeof names === "object" && !Array.isArray(names) &&
  Object.keys(names).length === LANGUAGES.length && LANGUAGES.every(lang => validName(names[lang]));

export const normalizedFrenchName = names => names.fr.normalize("NFC").toLocaleLowerCase("fr");
