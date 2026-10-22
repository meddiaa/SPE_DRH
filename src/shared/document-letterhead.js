export const letterheadFields = Object.freeze(["republicAr", "republicLatin", "ministryAr", "ministryLatin"]);
export const letterheadUploadMaxBytes = 4 * 1024 * 1024;

export function letterheadErrors(content) {
  if (!content || typeof content !== "object" || Array.isArray(content) ||
      Object.keys(content).some(key => !letterheadFields.includes(key))) return [...letterheadFields];
  return letterheadFields.filter(key => typeof content[key] !== "string" || !content[key].trim() ||
    content[key] !== content[key].trim() || [...content[key]].length > 180 ||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>\ufffe\uffff]/u.test(content[key]));
}
