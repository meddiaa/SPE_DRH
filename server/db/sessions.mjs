import { findAccountById } from "./accounts.mjs";
import { SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS, SESSION_TOUCH_SECONDS } from "../lib/session-policy.mjs";

export async function readSession(db, tokenHash, { lock = false } = {}) {
  // Mutations use locking current reads, independent of an earlier consistent-read
  // snapshot, and retain authority locks until their transaction commits.
  const [rows] = await db.execute(`SELECT user_id, csrf_token, expires_at, last_activity_at FROM portal_sessions
    WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP(3)
      AND created_at > UTC_TIMESTAMP(3) - INTERVAL ? SECOND
      AND last_activity_at > UTC_TIMESTAMP(3) - INTERVAL ? SECOND${lock ? " FOR UPDATE" : ""}`, [tokenHash, SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS]);
  if (!rows.length) return null;
  const account = await findAccountById(db, rows[0].user_id, { lock });
  if (!account || account.accountStatus !== "ACTIVE") return null;
  return { key: tokenHash, activityTouchDue: Date.now() - rows[0].last_activity_at.getTime() >= SESSION_TOUCH_SECONDS * 1000,
    session: { user: account.user, userId: account.userId, employeeId: account.employeeId,
    csrfToken: rows[0].csrf_token, expiresAt: rows[0].expires_at.getTime() } };
}

export async function touchSession(db, tokenHash) {
  // Conditional update cannot resurrect an expired/revoked session. Touch at
  // most once per minute so parallel reads do not serialize on this row.
  await db.execute(`UPDATE portal_sessions SET last_activity_at = UTC_TIMESTAMP(3)
    WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP(3)
      AND created_at > UTC_TIMESTAMP(3) - INTERVAL ? SECOND
      AND last_activity_at > UTC_TIMESTAMP(3) - INTERVAL ? SECOND
      AND last_activity_at < UTC_TIMESTAMP(3) - INTERVAL ? SECOND`,
    [tokenHash, SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS, SESSION_TOUCH_SECONDS]);
}

export async function saveSession(db, tokenHash, userId, csrfToken, expiresAt) {
  await db.execute(`INSERT INTO portal_sessions (token_hash, user_id, csrf_token, expires_at)
    VALUES (?, ?, ?, ?)`, [tokenHash, userId, csrfToken, new Date(expiresAt)]);
}

export async function removeSession(db, tokenHash) {
  await db.execute("DELETE FROM portal_sessions WHERE token_hash = ?", [tokenHash]);
}

export async function removeExpiredSessions(db) {
  await db.execute(`DELETE FROM portal_sessions WHERE expires_at <= UTC_TIMESTAMP(3)
    OR created_at <= UTC_TIMESTAMP(3) - INTERVAL ? SECOND
    OR last_activity_at <= UTC_TIMESTAMP(3) - INTERVAL ? SECOND`, [SESSION_ABSOLUTE_SECONDS, SESSION_IDLE_SECONDS]);
}
