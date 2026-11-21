import { randomBytes } from "node:crypto";
import { createPasswordHasher, encodePasswordHash } from "../lib/crypto.mjs";
import { inTransaction } from "./mysql.mjs";

// Fictional identities are inserted only with DB_SEED_DEMO=1 in development.
const demoPeople = [
  { number: "EMP-00001", first: "System", last: "Administrator", dob: "1980-01-01", email: "admin@demo.local" },
  { number: "EMP-00002", first: "Agent", last: "RH", dob: "1981-01-01", email: "rh@example.com" },
  { number: "EMP-00128", first: "Samira", last: "Benali", dob: "1990-01-01", email: "employee@example.com" },
  { number: "EMP-00888", first: "Nadia", last: "Test", dob: "1994-03-12", email: "nadia.test@example.com" },
  { number: "EMP-00997", first: "Nadia", last: "Test", dob: "1994-03-12", email: "limited.rh@example.com" }
];
const demoAccounts = [
  { username: "admin", password: "admin", number: "EMP-00001", publicId: "admin", name: "Administrator", role: "admin" },
  { username: "rh@example.com", password: "rhrh", number: "EMP-00002", publicId: "hr", name: "Agent RH", role: "hr" },
  { username: "employee@example.com", password: "employee", number: "EMP-00128", publicId: "employee", name: "Samira Benali", role: "employee" }
];

export async function hasActiveDemoStaff(pool) {
  const [admin, hr] = demoAccounts;
  const [rows] = await pool.execute(`SELECT 1 FROM users u LEFT JOIN user_profiles p ON p.user_id = u.user_id
    WHERE u.account_status = 'ACTIVE' AND (u.username IN (?, ?) OR p.public_id IN (?, ?)) LIMIT 1`,
  [admin.username, hr.username, admin.publicId, hr.publicId]);
  return rows.length > 0;
}

export async function seedDevelopment(pool) {
  const hasher = createPasswordHasher();
  const encoded = [];
  for (const account of demoAccounts) {
    const salt = randomBytes(16);
    encoded.push(encodePasswordHash(salt, await hasher(account.password, salt)));
  }
  await inTransaction(pool, async db => {
    for (const [code, name] of [
      ["DEMO-DRH", "Direction fictive des ressources humaines"],
      ["DEMO-FIN", "Direction fictive des finances"]
    ]) {
      const [existing] = await db.execute("SELECT direction_id FROM directions WHERE source_code = ?", [code]);
      if (!existing.length) await db.execute(`INSERT INTO directions
        (source_code, name, direction_type) VALUES (?, ?, 'DIRECTION_NORMALE')`, [code, name]);
    }
    for (const title of ["Poste fictif A", "Poste fictif B"]) {
      const [existing] = await db.execute("SELECT position_id FROM positions WHERE title = ?", [title]);
      if (!existing.length) await db.execute("INSERT INTO positions (title) VALUES (?)", [title]);
    }
    for (const [name, level] of [["Grade fictif A", 1], ["Grade fictif B", 2]]) {
      const [existing] = await db.execute("SELECT grade_id FROM grades WHERE grade_name = ?", [name]);
      if (!existing.length) await db.execute("INSERT INTO grades (grade_name, grade_level) VALUES (?, ?)", [name, level]);
    }
    for (const person of demoPeople) {
      await db.execute(`INSERT INTO employees
        (employee_number, first_name, last_name, date_of_birth, email)
        VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE employee_number = VALUES(employee_number)`,
      [person.number, person.first, person.last, person.dob, person.email]);
    }
    for (const [index, account] of demoAccounts.entries()) {
      const [rows] = await db.execute("SELECT user_id FROM users WHERE username = ?", [account.username]);
      if (rows.length) continue;
      const [employees] = await db.execute("SELECT employee_id FROM employees WHERE employee_number = ?", [account.number]);
      const [roles] = await db.execute("SELECT role_id FROM roles WHERE role_name = ?", [account.role]);
      const [created] = await db.execute(`INSERT INTO users (username, password_hash, employee_id)
        VALUES (?, ?, ?)`, [account.username, encoded[index], employees[0].employee_id]);
      await db.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [created.insertId, roles[0].role_id]);
      await db.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
        [created.insertId, account.publicId, account.name]);
    }
  });
}
