import { createHash } from "node:crypto";
import { inTransaction } from "./mysql.mjs";

function keyFor(scope, address) {
  if (!["LOGIN", "LOGIN_ACCOUNT", "REGISTRATION", "CIVIL_REGISTRY"].includes(scope) || typeof address !== "string" || address.length > 200) {
    throw new Error("Invalid rate limit key");
  }
  return createHash("sha256").update(`${scope}\0${address}`).digest();
}

// The row lock serializes competing processes. Database time keeps windows
// consistent across pool reconnects and server restarts. Addresses are not stored.
export async function consumeRateLimit(pool, scope, address, windowMs, limit) {
  const key = keyFor(scope, address);
  if (!Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 86400000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error("Invalid rate limit configuration");
  }
  return inTransaction(pool, async db => {
    // A no-op upsert acquires an exclusive lock even when the key exists.
    // INSERT IGNORE would acquire shared locks and deadlock on lock upgrades.
    await db.execute(`INSERT INTO security_rate_limits (scope, key_hash, attempts, expires_at)
      VALUES (?, ?, 0, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND))
      ON DUPLICATE KEY UPDATE attempts = attempts`, [scope, key, windowMs * 1000]);
    const [[row]] = await db.execute(`SELECT attempts,
      TIMESTAMPDIFF(MICROSECOND, UTC_TIMESTAMP(3), expires_at) AS remaining
      FROM security_rate_limits WHERE scope = ? AND key_hash = ? FOR UPDATE`, [scope, key]);
    const expired = Number(row.remaining) <= 0;
    if (!expired && row.attempts >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil(Number(row.remaining) / 1000000)) };
    if (expired) {
      await db.execute(`UPDATE security_rate_limits SET attempts = 1,
        expires_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND) WHERE scope = ? AND key_hash = ?`, [windowMs * 1000, scope, key]);
    } else {
      await db.execute("UPDATE security_rate_limits SET attempts = attempts + 1 WHERE scope = ? AND key_hash = ?", [scope, key]);
    }
    return { allowed: true, retryAfter: 0 };
  });
}

export async function clearRateLimit(db, scope, address) {
  await db.execute("DELETE FROM security_rate_limits WHERE scope = ? AND key_hash = ?", [scope, keyFor(scope, address)]);
}

export async function removeExpiredRateLimits(db) {
  await db.execute("DELETE FROM security_rate_limits WHERE expires_at <= UTC_TIMESTAMP(3) LIMIT 1000");
}
