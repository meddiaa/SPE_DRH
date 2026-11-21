import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isValidNin } from "../../src/features/hr/career-field-validation.js";

const required = ["nin", "firstNameAr", "familyNameAr", "firstNameLatin", "familyNameLatin", "birthDate"];
export const registryFields = Object.freeze([...required, "birthPlace", "birthDateEstimated",
  "fatherFirstNameAr", "motherFirstNameAr", "motherFamilyNameAr", "birthRegistryCommuneCode"]);
const requiredMask = (1 << required.length) - 1;
const fullMask = (1 << registryFields.length) - 1;
const lifetime = 15 * 60 * 1000;
const present = value => typeof value === "string" && value.length > 0;

// The proof carries only a field mask, an expiry and a MAC. Its inputs stay out of the token.
export function createCivilRegistryProof({ now = Date.now } = {}) {
  const key = randomBytes(32);
  const valuesFor = (mask, values) => registryFields.filter((_, index) => mask & (1 << index))
    .map(name => values?.[name]);
  const sign = (sessionKey, expires, mask, values) => createHmac("sha256", key)
    .update(JSON.stringify(["civil-registry/v1", sessionKey, expires, mask, values])).digest();
  return {
    issue(sessionKey, identity) {
      if (!present(sessionKey) || !isValidNin(identity?.nin) || !required.every(name => present(identity[name]))) {
        throw new Error("Invalid registry proof input");
      }
      const mask = registryFields.reduce((bits, name, index) => present(identity[name]) ? bits | (1 << index) : bits, 0);
      const expires = now() + lifetime;
      const mac = sign(sessionKey, expires, mask, valuesFor(mask, identity)).toString("hex");
      return `${expires}.${mask}.${mac}`;
    },
    verify(sessionKey, data, token) {
      if (!present(sessionKey) || !isValidNin(data?.nin) || typeof token !== "string") return false;
      const parts = /^(\d{1,15})\.(\d{1,4})\.([0-9a-f]{64})$/u.exec(token);
      if (!parts) return false;
      const expires = Number(parts[1]);
      const mask = Number(parts[2]);
      const currentTime = now();
      if (expires <= currentTime || expires > currentTime + lifetime || mask > fullMask ||
          (mask & requiredMask) !== requiredMask) return false;
      const codeBit = 1 << (registryFields.length - 1);
      if (!(mask & codeBit) && data.birthRegistryCommuneCode) return false;
      const values = valuesFor(mask, data);
      return values.every(present) && timingSafeEqual(sign(sessionKey, expires, mask, values), Buffer.from(parts[3], "hex"));
    }
  };
}
