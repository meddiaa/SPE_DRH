import assert from "node:assert/strict";
import { test } from "node:test";
import { createDevelopmentAccount, DevelopmentAccountError } from "../server/db/development-account.mjs";

const employee = { employee_id: 37, employee_number: "000000001234", first_name: "Test", last_name: "Employee" };

function fakePool({ employeeRow = employee, sections = ["civil", "initial", "current"], existing = [], failAudit = false } = {}) {
  const calls = [];
  const state = { users: [], roles: [], profiles: [], audits: [], committed: false, rolledBack: false };
  const db = { async execute(sql, args = []) {
    calls.push({ sql, args });
    if (sql.startsWith("SELECT employee_id")) return [[...(employeeRow ? [employeeRow] : [])]];
    if (sql.startsWith("SELECT section FROM employee_career_records")) return [sections.map(section => ({ section }))];
    if (sql.startsWith("SELECT user_id FROM users")) return [existing];
    if (sql.includes("FROM roles WHERE role_name")) return [[{ role_id: 1 }]];
    if (sql.startsWith("INSERT INTO users")) { state.users.push(args); return [{ insertId: 81 }]; }
    if (sql.startsWith("INSERT INTO user_roles")) { state.roles.push(args); return [{}]; }
    if (sql.startsWith("INSERT INTO user_profiles")) { state.profiles.push(args); return [{}]; }
    if (sql.startsWith("INSERT INTO audit_logs")) {
      if (failAudit) throw new Error("audit unavailable");
      state.audits.push(args);
      return [{}];
    }
    throw new Error(`Unexpected query: ${sql}`);
  } };
  const pool = {
    async getConnection() { return { ...db, async beginTransaction() {}, async commit() { state.committed = true; },
      async rollback() { state.rolledBack = true; state.users.length = 0; state.roles.length = 0; state.profiles.length = 0; state.audits.length = 0; },
      release() {} }; }
  };
  return { pool, calls, state };
}

const input = { employeeNumber: employee.employee_number, username: "career.test.000000001234@example.com",
  password: "Dev-abcdefghijklmnopqrstuvwxyz0123456789", hasher: async () => Buffer.alloc(64, 7) };

test("creates an employee-only account linked to the exact employee and audits without credentials or PII", async () => {
  const { pool, calls, state } = fakePool();
  const result = await createDevelopmentAccount(pool, input);
  assert.deepEqual(result, { userId: 81, employeeId: employee.employee_id, username: input.username });
  assert.equal(state.committed, true);
  assert.equal(state.users.length, 1);
  assert.equal(state.users[0][0], input.username);
  assert.match(state.users[0][1], /^scrypt-v1\$/u);
  assert.equal(state.users[0][2], employee.employee_id);
  assert.deepEqual(state.roles, [[81, 1]]);
  assert.equal(state.profiles.length, 1);
  assert.equal(state.audits.length, 1);
  const audit = state.audits[0];
  assert.equal(audit[0], null);
  assert.equal(audit[1], "CREATE");
  assert.equal(audit[2], "USER");
  assert.equal(audit[7], "Development employee account created");
  assert.doesNotMatch(JSON.stringify(audit), /Test|Employee|career\.test|Dev-abcdefghijklmnopqrstuvwxyz|scrypt-v1/u);
  assert.ok(calls.some(({ sql }) => /WHERE employee_number = \? FOR UPDATE/u.test(sql)));
  assert.ok(calls.some(({ sql }) => /employee_career_records[\s\S]*FOR UPDATE/u.test(sql)));
});

test("rejects an unknown employee and rolls back without inserts", async () => {
  const { pool, state } = fakePool({ employeeRow: null });
  await assert.rejects(createDevelopmentAccount(pool, input), error => error instanceof DevelopmentAccountError && error.code === "employee_not_found");
  assert.equal(state.rolledBack, true);
  assert.equal(state.users.length, 0);
});

test("rejects employees missing any required saved section", async () => {
  const { pool, state } = fakePool({ sections: ["civil", "current"] });
  await assert.rejects(createDevelopmentAccount(pool, input), error => error.code === "career_records_incomplete");
  assert.equal(state.rolledBack, true);
  assert.equal(state.users.length, 0);
});

test("refuses an existing username or employee account without changing it", async () => {
  const { pool, state } = fakePool({ existing: [{ user_id: 8 }] });
  await assert.rejects(createDevelopmentAccount(pool, input), error => error.code === "account_exists");
  assert.equal(state.rolledBack, true);
  assert.equal(state.users.length, 0);
});

test("rolls back account, role, and profile if the audit insert fails", async () => {
  const { pool, state } = fakePool({ failAudit: true });
  await assert.rejects(createDevelopmentAccount(pool, input), /audit unavailable/u);
  assert.equal(state.rolledBack, true);
  assert.deepEqual([state.users.length, state.roles.length, state.profiles.length, state.audits.length], [0, 0, 0, 0]);
});
