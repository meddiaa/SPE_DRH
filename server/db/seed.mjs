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

export async function seedDevelopment(pool) {
  const hasher = createPasswordHasher();
  const encoded = [];
  for (const account of demoAccounts) {
    const salt = randomBytes(16);
    encoded.push(encodePasswordHash(salt, await hasher(account.password, salt)));
  }
  await inTransaction(pool, async db => {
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
