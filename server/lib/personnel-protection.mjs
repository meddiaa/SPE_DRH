import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const envelopeVersion = 1;
const sections = new Set(["civil", "initial", "current", "document-request", "leave-request", "issued-document", "career-history"]);

function deriveKey(masterKey, purpose) {
  return Buffer.from(hkdfSync("sha256", masterKey, Buffer.from("spe-drh-personnel-v1"), Buffer.from(purpose), 32));
}

function decodeMasterKey(value) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    throw new Error("PERSONNEL_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) {
    throw new Error("PERSONNEL_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
}

function contextBytes(context) {
  const purpose = context?.purpose ?? "payload";
  if (!context || !Number.isSafeInteger(Number(context.employeeId)) || Number(context.employeeId) < 1 ||
      !sections.has(context.section) || !Number.isSafeInteger(Number(context.version)) || Number(context.version) < 1 ||
      !["payload", "reason"].includes(purpose)) {
    throw new TypeError("Personnel encryption context is invalid");
  }
  const values = [Number(context.employeeId), context.section, Number(context.version), purpose];
  if (context.section === "career-history") {
    if (!Number.isSafeInteger(Number(context.recordId)) || Number(context.recordId) < 1 ||
        !["rank", "senior-position", "senior-function"].includes(context.kind)) {
      throw new TypeError("Personnel encryption context is invalid");
    }
    values.push(Number(context.recordId), context.kind);
  }
  return Buffer.from(JSON.stringify(values));
}

function decodeEnvelope(envelope) {
  let value = envelope;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { throw new Error("Protected personnel data is invalid"); }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || value.v !== envelopeVersion ||
      typeof value.iv !== "string" || typeof value.tag !== "string" || typeof value.ciphertext !== "string") {
    throw new Error("Protected personnel data is invalid");
  }
  if (Object.keys(value).length !== 4 || !["v", "iv", "tag", "ciphertext"].every(key => Object.hasOwn(value, key))) {
    throw new Error("Protected personnel data is invalid");
  }
  const iv = Buffer.from(value.iv, "base64");
  const tag = Buffer.from(value.tag, "base64");
  const ciphertext = Buffer.from(value.ciphertext, "base64");
  if (iv.length !== 12 || tag.length !== 16 || iv.toString("base64") !== value.iv ||
      tag.toString("base64") !== value.tag || ciphertext.toString("base64") !== value.ciphertext) {
    throw new Error("Protected personnel data is invalid");
  }
  return { iv, tag, ciphertext };
}

export function createPersonnelProtection(env = process.env) {
  const masterKey = decodeMasterKey(env?.PERSONNEL_ENCRYPTION_KEY);
  const encryptionKey = deriveKey(masterKey, "career-record-encryption");
  const indexKey = deriveKey(masterKey, "career-record-blind-index");

  return Object.freeze({
    encrypt(data, context) {
      const aad = contextBytes(context);
      const iv = randomBytes(12);
      const cipher = createCipheriv(algorithm, encryptionKey, iv);
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(data), "utf8"),
        cipher.final()
      ]);
      return JSON.stringify({
        v: envelopeVersion,
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        ciphertext: ciphertext.toString("base64")
      });
    },
    decrypt(envelope, context) {
      const aad = contextBytes(context);
      const { iv, tag, ciphertext } = decodeEnvelope(envelope);
      try {
        const decipher = createDecipheriv(algorithm, encryptionKey, iv);
        decipher.setAAD(aad);
        decipher.setAuthTag(tag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
        return JSON.parse(plaintext);
      } catch {
        throw new Error("Protected personnel data could not be authenticated");
      }
    },
    blindIndex(value, purpose) {
      if (typeof value !== "string" || value.length === 0 || value.length > 256 ||
          !["nin", "socialSecurityNumber", "career-history"].includes(purpose)) {
        throw new TypeError("Personnel blind index input is invalid");
      }
      const canonical = value.normalize("NFC").trim();
      return createHmac("sha256", indexKey)
        .update(purpose, "utf8")
        .update("\0", "utf8")
        .update(canonical, "utf8")
        .digest();
    }
  });
}
