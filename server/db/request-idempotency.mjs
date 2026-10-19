import { createHash } from "node:crypto";

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort()
    .map(key => [key, canonical(value[key])]));
  return value;
}

export function requestPayloadHash(value) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest();
}

// Called inside the submission transaction. INSERT IGNORE serializes concurrent
// first uses of a key; the following row lock returns the committed result.
export async function lockSubmissionKey(db, { userId, scope, key, payload }) {
  const hash = requestPayloadHash(payload);
  await db.execute(`INSERT IGNORE INTO request_idempotency
    (user_id, scope, idempotency_key, payload_hash) VALUES (?, ?, ?, ?)`, [userId, scope, key, hash]);
  const [rows] = await db.execute(`SELECT payload_hash, entity_id FROM request_idempotency
    WHERE user_id = ? AND scope = ? AND idempotency_key = ? FOR UPDATE`, [userId, scope, key]);
  const prior = rows[0];
  if (!prior) throw new Error("Idempotency record missing");
  if (!Buffer.from(prior.payload_hash).equals(hash)) return { conflict: true };
  return prior.entity_id === null ? { fresh: true } : { entityId: Number(prior.entity_id) };
}

export async function saveSubmissionResult(db, { userId, scope, key, entityId }) {
  await db.execute(`UPDATE request_idempotency SET entity_id = ?
    WHERE user_id = ? AND scope = ? AND idempotency_key = ?`, [entityId, userId, scope, key]);
}
