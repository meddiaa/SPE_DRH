import assert from "node:assert/strict";
import { test } from "node:test";
import { listPersonnel } from "../server/db/personnel.mjs";
import { importPersonnel } from "../server/db/personnel-import.mjs";
import { createPersonnelFeature } from "../server/features/personnel.mjs";

function employeeRow(overrides = {}) {
  return {
    employee_id: 7,
    employee_number: "MAT-0007",
    internal_code: "00123456",
    first_name: "Nadia",
    last_name: "Benali",
    employment_status: "ACTIVE",
    direction_id: 3,
    direction_name: "Direction générale",
    direction_type: "DIRECTION_GENERALE",
    parent_direction_id: null,
    position_id: null,
    position_title: null,
    grade_id: null,
    grade_name: null,
    grade_level: null,
    ...overrides
  };
}

function responseRecorder() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body || ""; }
  };
}

function listRequest(search = "") {
  return { method: "GET", url: `/api/hr/employees${search}`, socket: { remoteAddress: "127.0.0.1" } };
}

function hrAuth({ role = "hr", permitted = true } = {}) {
  return {
    async getSession() {
      return { session: { userId: 42, user: { role } } };
    },
    hasPermission(_current, permission) {
      return permission === "employees.view" && permitted;
    }
  };
}

const importDirections = `code,name,direction_type,parent_code,description
DG,Direction generale,DIRECTION_GENERALE,,
`;
const employeeHeaders = "employee_number,first_name,last_name,date_of_birth,place_of_birth,email,phone,recruitment_date,direction_code,employment_status";
const existingEmployee = (overrides = {}) => ({
  employee_id: 17,
  employee_number: "MAT-0017",
  internal_code: "KEEP-0017",
  first_name: "Nadia",
  last_name: "Benali",
  date_of_birth: "1990-01-02",
  place_of_birth: "Alger",
  email: "nadia@example.com",
  phone: "0550000000",
  recruitment_date: "2020-03-04",
  direction_code: "DG",
  employment_status: "ACTIVE",
  ...overrides
});
const importEmployeeRow = (employeeNumber = "MAT-0017", email = "nadia@example.com", status = "ACTIVE") =>
  `${employeeNumber},Nadia,Benali,1990-01-02,Alger,${email},0550000000,2020-03-04,DG,${status}`;

function importMockPool(existingEmployees) {
  const operations = [];
  const queries = [];
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async query(sql) {
      operations.push("query");
      queries.push({ kind: "query", sql });
      if (sql.startsWith("SELECT d.direction_id")) return [[{
        direction_id: 9, source_code: "DG", name: "Direction generale",
        direction_type: "DIRECTION_GENERALE", description: null, parent_code: null
      }], []];
      if (sql.startsWith("SELECT e.*, d.source_code")) return [existingEmployees, []];
      if (sql.startsWith("SELECT CURRENT_USER()")) return [[{ principal: "fixture@localhost" }], []];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async execute(sql, params) {
      operations.push("execute");
      queries.push({ kind: "execute", sql, params });
      return [{ insertId: 100 }, []];
    },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); }
  };
  return { operations, queries, pool: { async getConnection() { operations.push("connection"); return connection; } } };
}

test("listPersonnel binds every registry filter and maps internalCode separately from employeeNumber", async () => {
  const calls = [];
  const injectedQuery = "x' OR 1=1 --";
  const filters = { query: injectedQuery, name: "Nadia Benali", internalCode: "00123", status: "ACTIVE", page: 3, pageSize: 10 };
  const db = {
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 21 }], []];
      return [[employeeRow()], []];
    }
  };

  const result = await listPersonnel(db, filters);

  assert.equal(result.page, 3);
  assert.equal(result.pageSize, 10);
  assert.equal(result.total, 21);
  assert.equal(result.employees[0].employeeNumber, "MAT-0007");
  assert.equal(result.employees[0].internalCode, "00123456");
  assert.notEqual(result.employees[0].internalCode, result.employees[0].employeeNumber);
  assert.equal(calls.length, 2);
  for (const { sql, params } of calls) {
    assert.deepEqual(params.slice(0, 4), [injectedQuery, "Nadia Benali", "00123", "ACTIVE"]);
    assert.doesNotMatch(sql, /x' OR 1=1/u);
    assert.match(sql, /e\.internal_code/u);
    assert.match(sql, /e\.employee_number/u);
    assert.match(sql, /e\.employment_status = \?/u);
  }
  assert.match(calls[0].sql, /INSTR\(LOWER\(CONCAT_WS\(' ', e\.first_name, e\.last_name\)\), LOWER\(\?\)\)/u);
  assert.match(calls[0].sql, /INSTR\(LOWER\(COALESCE\(e\.internal_code, ''\)\), LOWER\(\?\)\)/u);
  assert.match(calls[1].sql, /LIMIT \? OFFSET \?/u);
  assert.deepEqual(calls[1].params.slice(-2), [10, 20]);
});

test("personnel list rejects malformed filter values before opening a transaction", async t => {
  const invalidSearches = [
    ["invalid status", "?status=FIRED"],
    ["overlong name", `?name=${"n".repeat(101)}`],
    ["overlong internal code", `?internalCode=${"c".repeat(65)}`],
    ["control character in name", "?name=na%0Ddia"],
    ["format character in internal code", "?internalCode=code%E2%80%8E"]
  ];

  for (const [label, search] of invalidSearches) {
    await t.test(label, async () => {
      let connectionRequests = 0;
      const pool = { async getConnection() { connectionRequests += 1; throw new Error("should not connect"); } };
      const feature = createPersonnelFeature(hrAuth(), pool);
      const response = responseRecorder();

      assert.equal(await feature.handle(listRequest(search), response, "/api/hr/employees"), true);
      assert.equal(response.statusCode, 400);
      assert.deepEqual(JSON.parse(response.body), { error: "Invalid search" });
      assert.equal(connectionRequests, 0);
    });
  }
});

test("guest and employee sessions cannot read the HR personnel directory", async t => {
  for (const [label, auth, expectedStatus] of [
    ["guest", { async getSession() { return null; }, hasPermission() { return false; } }, 401],
    ["employee", hrAuth({ role: "employee" }), 403]
  ]) {
    await t.test(label, async () => {
      let connectionRequests = 0;
      const pool = { async getConnection() { connectionRequests += 1; throw new Error("should not connect"); } };
      const feature = createPersonnelFeature(auth, pool);
      const response = responseRecorder();

      assert.equal(await feature.handle(listRequest(), response, "/api/hr/employees"), true);
      assert.equal(response.statusCode, expectedStatus);
      assert.equal(connectionRequests, 0);
    });
  }
});

test("authorized HR registry reads return results and append the read audit in the same transaction", async () => {
  const operations = [];
  const queries = [];
  const row = employeeRow();
  const connection = {
    async beginTransaction() { operations.push("begin"); },
    async execute(sql, params) {
      operations.push("execute");
      queries.push({ sql, params });
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 1 }], []];
      if (sql.startsWith("SELECT e.employee_id")) return [[row], []];
      if (sql.startsWith("INSERT INTO audit_logs")) return [{ insertId: 99 }, []];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async commit() { operations.push("commit"); },
    async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); }
  };
  const pool = { async getConnection() { operations.push("connection"); return connection; } };
  const feature = createPersonnelFeature(hrAuth(), pool);
  const response = responseRecorder();

  assert.equal(await feature.handle(listRequest("?internalCode=0012&status=ACTIVE"), response, "/api/hr/employees"), true);

  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.body);
  assert.equal(payload.total, 1);
  assert.equal(payload.employees[0].internalCode, "00123456");
  assert.equal(payload.employees[0].employeeNumber, "MAT-0007");
  assert.deepEqual(operations, ["connection", "begin", "execute", "execute", "execute", "commit", "release"]);
  const audit = queries.at(-1);
  assert.match(audit.sql, /^INSERT INTO audit_logs/u);
  assert.deepEqual(audit.params.slice(0, 5), [42, "READ", "EMPLOYEE_LIST", null, "127.0.0.1"]);
  assert.equal(audit.params[7], "RH personnel list read");
  assert.deepEqual(JSON.parse(audit.params[9]), { page: 1, results: 1 });
  assert.equal(queries[0].params[0], "0012");
  assert.equal(queries[0].params[1], "ACTIVE");
});

test("employee detail fails closed without the personnel protection key", async () => {
  const pool = { getConnection() { throw new Error("Must not read protected data"); } };
  const feature = createPersonnelFeature(hrAuth(), pool, null);
  const response = responseRecorder();
  await feature.handle({ ...listRequest(), url: "/api/hr/employees/7" }, response, "/api/hr/employees/7");
  assert.equal(response.statusCode, 503);
  assert.deepEqual(JSON.parse(response.body), { error: "Service temporarily unavailable", code: "SERVICE_UNAVAILABLE" });
});

test("revoked HR authority blocks the linked dossier before any personnel query", async () => {
  let sessions = 0;
  const operations = [];
  const auth = { ...hrAuth(), async getSession() {
    sessions += 1;
    return sessions === 1 ? { key: "synthetic-session", session: { userId: 42, user: { role: "hr" } } } : null;
  } };
  const connection = { async beginTransaction() { operations.push("begin"); },
    execute() { throw new Error("Must not read personnel after revocation"); },
    async commit() { operations.push("commit"); }, async rollback() { operations.push("rollback"); },
    release() { operations.push("release"); } };
  const feature = createPersonnelFeature(auth, { async getConnection() { return connection; } }, {});
  const response = responseRecorder();
  await feature.handle({ ...listRequest(), url: "/api/hr/employees/7" }, response, "/api/hr/employees/7");
  assert.equal(response.statusCode, 403);
  assert.equal(sessions, 2);
  assert.deepEqual(operations, ["begin", "commit", "release"]);
});

test("personnel import rejects a code owned by another employee and rolls back before inserts", async () => {
  const fixture = importMockPool([existingEmployee()]);
  const employeesCsv = `${employeeHeaders},internal_code\n${importEmployeeRow("MAT-NEW", "new@example.com")},KEEP-0017\n`;

  await assert.rejects(importPersonnel(fixture.pool, {
    directionsCsv: importDirections, employeesCsv, sourceLabel: "mock-source", apply: true
  }), /Internal code belongs to another record/u);

  assert.deepEqual(fixture.operations, ["connection", "begin", "query", "query", "rollback", "release"]);
  assert.equal(fixture.queries.some(({ sql }) => /INSERT INTO (employees|personnel_import_batches)|UPDATE employees/u.test(sql)), false);
});

test("replaying the original ten-column source leaves an existing internal code untouched", async () => {
  const fixture = importMockPool([existingEmployee()]);
  const employeesCsv = `${employeeHeaders}\n${importEmployeeRow()}\n`;

  const result = await importPersonnel(fixture.pool, {
    directionsCsv: importDirections, employeesCsv, sourceLabel: "original-source", apply: true
  });

  assert.equal(result.employees.unchanged, 1);
  assert.equal(result.employees.inserted, 0);
  assert.equal(result.apply, true);
  assert.equal(fixture.queries.some(({ sql }) => /INSERT INTO employees|UPDATE employees/u.test(sql)), false);
  assert.equal(fixture.queries.some(({ sql }) => sql.startsWith("INSERT INTO personnel_import_batches")), true);
  assert.deepEqual(fixture.operations.slice(-2), ["commit", "release"]);
});

test("personnel import rejects a supplied code that conflicts with the same employee's assigned code", async () => {
  const fixture = importMockPool([existingEmployee()]);
  const employeesCsv = `${employeeHeaders},internal_code\n${importEmployeeRow()},REPLACEMENT-0017\n`;

  await assert.rejects(importPersonnel(fixture.pool, {
    directionsCsv: importDirections, employeesCsv, sourceLabel: "mock-source", apply: true
  }), /Existing employee conflicts with input row/u);

  assert.deepEqual(fixture.operations, ["connection", "begin", "query", "query", "rollback", "release"]);
  assert.equal(fixture.queries.some(({ sql }) => /INSERT INTO (employees|personnel_import_batches)|UPDATE employees/u.test(sql)), false);
});
