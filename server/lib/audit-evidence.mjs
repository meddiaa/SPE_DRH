import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const genesis = "0".repeat(64);
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
};

export function createAuditEvidence(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("Audit export needs an independent 32-byte key");
  const hashFor = (auditId, event, previousHash) => createHash("sha256")
    .update(JSON.stringify([String(auditId), canonical(event), previousHash])).digest("hex");
  const signatureFor = hash => createHmac("sha256", key).update(hash).digest("hex");
  const validHash = hash => typeof hash === "string" && /^[a-f0-9]{64}$/u.test(hash);
  return Object.freeze({
    sign(auditId, event, previousHash = genesis) {
      if (!/^[1-9][0-9]{0,18}$/u.test(String(auditId)) || !validHash(previousHash)) throw new Error("Invalid audit checkpoint");
      const hash = hashFor(auditId, event, previousHash);
      return { auditId: String(auditId), event, previousHash, hash, signature: signatureFor(hash) };
    },
    verify(records, { afterId = "0", previousHash = genesis } = {}) {
      if (!/^(0|[1-9][0-9]{0,18})$/u.test(String(afterId)) || !validHash(previousHash)) throw new Error("Invalid audit checkpoint");
      let lastId = BigInt(afterId), lastHash = previousHash;
      for (const record of records) {
        if (!/^[1-9][0-9]{0,18}$/u.test(String(record?.auditId)) || BigInt(record.auditId) <= lastId ||
            record.previousHash !== lastHash || !validHash(record.hash) || !validHash(record.signature) ||
            record.hash !== hashFor(record.auditId, record.event, lastHash) ||
            !timingSafeEqual(Buffer.from(record.signature, "hex"), Buffer.from(signatureFor(record.hash), "hex"))) {
          throw new Error("Audit evidence verification failed");
        }
        lastId = BigInt(record.auditId); lastHash = record.hash;
      }
      return { afterId: String(lastId), previousHash: lastHash };
    }
  });
}
