import { randomBytes, randomUUID } from "node:crypto";
import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { encodePasswordHash } from "../lib/crypto.mjs";
import { accountInputErrors } from "../../src/shared/admin-management.js";

export async function accountCandidates(pool, { q = "", page = 1, userId, ip }) {
  return inTransaction(pool, async db => {
    const where = `FROM employees e JOIN employee_career_records c ON c.employee_id = e.employee_id AND c.section = 'civil'
      WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id = e.employee_id)
      AND INSTR(LOWER(CONCAT_WS(' ', e.employee_number, e.internal_code, e.first_name, e.last_name)), LOWER(?)) > 0`;
    const [[count]] = await db.execute(`SELECT COUNT(*) AS total ${where}`, [q]);
    const [rows] = await db.execute(`SELECT e.employee_id, e.employee_number, e.internal_code, e.first_name, e.last_name, c.version
      ${where} ORDER BY e.employee_id LIMIT ? OFFSET ?`, [q, 25, (page - 1) * 25]);
    const employees = rows.map(row => ({ id: row.employee_id, employeeNumber: row.employee_number,
      internalCode: row.internal_code, displayName: [row.first_name, row.last_name].filter(Boolean).join(" "),
      civilVersion: Number(row.version) }));
    await appendAudit(db, { userId, ip, action: "READ", entityType: "USER_CANDIDATES",
      description: "Administrator read unlinked personnel identities", newValues: { employeeIds: employees.map(row => row.id), page } });
    return { employees, total: Number(count.total), page, pageSize: 25 };
  });
}

export async function createManagedAccount(pool, input, { userId, ip, passwordHash, authorize }) {
  const fields = accountInputErrors(input);
  if (fields.length) return { status: 400, error: "INVALID_FIELDS", fields };
  const salt = randomBytes(16);
  const encoded = encodePasswordHash(salt, await passwordHash(input.password, salt));
  try {
    return await inTransaction(pool, async db => {
      if (!await authorize(db)) return { status: 403, error: "Forbidden" };
      const [rows] = await db.execute(`SELECT e.employee_id, e.employee_number, e.first_name, e.last_name, c.version
        FROM employees e JOIN employee_career_records c ON c.employee_id = e.employee_id AND c.section = 'civil'
        WHERE e.employee_id = ? FOR UPDATE`, [input.employeeId]);
      const employee = rows[0];
      if (!employee || Number(employee.version) !== input.expectedCivilVersion) return { status: 409, error: "EMPLOYEE_CHANGED" };
      const [accounts] = await db.execute("SELECT user_id FROM users WHERE employee_id = ? OR username = ? LIMIT 1 FOR UPDATE",
        [input.employeeId, input.username]);
      if (accounts.length) return { status: 409, error: "ACCOUNT_EXISTS" };
      const [roles] = await db.execute("SELECT role_id FROM roles WHERE role_name = ?", [input.role]);
      if (roles.length !== 1) throw new Error("Account role unavailable");
      const [created] = await db.execute("INSERT INTO users (username, password_hash, employee_id) VALUES (?, ?, ?)",
        [input.username, encoded, input.employeeId]);
      await db.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [created.insertId, roles[0].role_id]);
      const displayName = [employee.first_name, employee.last_name].filter(Boolean).join(" ");
      await db.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
        [created.insertId, randomUUID(), displayName || input.username]);
      await appendAudit(db, { userId, ip, action: "CREATE", entityType: "USER", entityId: created.insertId,
        description: "Administrator provisioned a personnel account", newValues: { employeeId: input.employeeId,
          role: input.role, civilVersion: input.expectedCivilVersion } });
      return { status: 201, user: { username: input.username, role: input.role, displayName,
        employeeNumber: employee.employee_number } };
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return { status: 409, error: "ACCOUNT_EXISTS" };
    throw error;
  }
}
