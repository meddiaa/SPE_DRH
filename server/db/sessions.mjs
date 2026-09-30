import { findAccountById } from "./accounts.mjs";

export async function readSession(db, tokenHash) {
  const [rows] = await db.execute(`SELECT user_id, csrf_token, expires_at FROM portal_sessions
    WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP(3)`, [tokenHash]);
  if (!rows.length) return null;
  const account = await findAccountById(db, rows[0].user_id);
  if (!account || account.accountStatus !== "ACTIVE") return null;
  return { key: tokenHash, session: { user: account.user, userId: account.userId, employeeId: account.employeeId,
    csrfToken: rows[0].csrf_token, expiresAt: rows[0].expires_at.getTime() } };
}

export async function saveSession(db, tokenHash, userId, csrfToken, expiresAt) {
  await db.execute(`INSERT INTO portal_sessions (token_hash, user_id, csrf_token, expires_at)
    VALUES (?, ?, ?, ?)`, [tokenHash, userId, csrfToken, new Date(expiresAt)]);
}

export async function removeSession(db, tokenHash) {
  await db.execute("DELETE FROM portal_sessions WHERE token_hash = ?", [tokenHash]);
}

export async function removeExpiredSessions(db) {
  await db.query("DELETE FROM portal_sessions WHERE expires_at <= UTC_TIMESTAMP(3)");
}
