import { randomBytes } from "node:crypto";
import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { createPasswordHasher, encodePasswordHash } from "../lib/crypto.mjs";

const REQUIRED_SECTIONS = ["civil", "initial", "current"];
const usernamePattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u;

export class DevelopmentAccountError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DevelopmentAccountError";
    this.code = code;
  }
}

/** Create a linked employee login for local development. Never changes employee data. */
export async function createDevelopmentAccount(pool, {
  employeeNumber, username, password, actorId = null, hasher = createPasswordHasher()
}) {
  if (typeof employeeNumber !== "string" || !employeeNumber.trim() || employeeNumber.length > 50 ||
      typeof username !== "string" || username.length > 100 || !usernamePattern.test(username) ||
      typeof password !== "string" || password.length < 32 ||
      (actorId !== null && (!Number.isSafeInteger(actorId) || actorId < 1))) {
    throw new DevelopmentAccountError("invalid_input", "Employee number, email-like username, and a strong password are required");
  }

  const salt = randomBytes(16);
  const passwordHash = encodePasswordHash(salt, await hasher(password, salt));
  return inTransaction(pool, async db => {
    const [employees] = await db.execute(`SELECT employee_id, employee_number, first_name, last_name
      FROM employees WHERE employee_number = ? FOR UPDATE`, [employeeNumber.trim()]);
    const employee = employees[0];
    if (!employee) throw new DevelopmentAccountError("employee_not_found", "Employee number was not found");

    const [sections] = await db.execute(`SELECT section FROM employee_career_records
      WHERE employee_id = ? AND section IN ('civil', 'initial', 'current') FOR UPDATE`, [employee.employee_id]);
    const saved = new Set(sections.map(row => row.section));
    if (REQUIRED_SECTIONS.some(section => !saved.has(section))) {
      throw new DevelopmentAccountError("career_records_incomplete", "Employee must have saved civil, initial, and current records");
    }

    const [existing] = await db.execute(`SELECT user_id FROM users
      WHERE username = ? OR employee_id = ? LIMIT 1 FOR UPDATE`, [username, employee.employee_id]);
    if (existing.length) throw new DevelopmentAccountError("account_exists", "Username or employee already has an account");

    const [roles] = await db.execute("SELECT role_id FROM roles WHERE role_name = 'employee'");
    if (!roles.length) throw new DevelopmentAccountError("employee_role_missing", "Employee role is unavailable");

    const [created] = await db.execute(`INSERT INTO users (username, password_hash, employee_id)
      VALUES (?, ?, ?)`, [username, passwordHash, employee.employee_id]);
    await db.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [created.insertId, roles[0].role_id]);
    await db.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
      [created.insertId, `development-${randomBytes(16).toString("hex")}`,
        [employee.first_name, employee.last_name].filter(Boolean).join(" ") || username]);
    await appendAudit(db, { userId: actorId, action: "CREATE", entityType: "USER", entityId: created.insertId,
      description: "Development employee account created", newValues: { role: "employee", employeeId: employee.employee_id, source: "development-cli" } });
    return { userId: created.insertId, employeeId: employee.employee_id, username };
  });
}
