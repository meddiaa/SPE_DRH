import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assertMigrated, migrate } from "../server/db/migrate.mjs";
import { splitSqlStatements } from "../server/db/sql-statements.mjs";

const file = "001_fixture.sql";
const sql = "-- Migration fixture\nCREATE TABLE fixture (id INT PRIMARY KEY);\n";
const digest = value => createHash("sha256").update(value).digest("hex");

test("migration separators ignore comments, quoted text and escaped identifiers", () => {
  assert.deepEqual(splitSqlStatements("-- comment; ignored\nSELECT 'a;b'; /* hidden; */ SELECT `a;b`; # end;\nSELECT 'it''s; ok';"),
    ["SELECT 'a;b'", "SELECT `a;b`", "SELECT 'it''s; ok'"]);
  assert.throws(() => splitSqlStatements("SELECT 'unfinished"), /Unterminated/u);
  assert.throws(() => splitSqlStatements("/* unfinished"), /Unterminated/u);
});

async function fixture(contents, prior, work) {
  const directory = await mkdtemp(join(tmpdir(), "drh-migration-test-"));
  const statements = [];
  const writes = [];
  const rows = prior ? [{ version: file, ...prior }] : [];
  const connection = {
    async query(statement) {
      if (statement === "SELECT DATABASE() AS name") return [[{ name: "fixture" }]];
      if (statement === "SHOW TABLES") return [[{ table: "schema_migrations" }]];
      if (statement.startsWith("SELECT version, checksum, status")) return [rows];
      if (!statement.startsWith("CREATE TABLE IF NOT EXISTS schema_migrations")) statements.push(statement);
      return [[]];
    },
    async execute(statement, values) {
      if (statement.startsWith("SELECT GET_LOCK")) return [[{ acquired: 1 }]];
      if (!statement.startsWith("SELECT RELEASE_LOCK")) writes.push({ statement, values });
      return [[]];
    },
    release() {}
  };
  const pool = { getConnection: async () => connection, query: connection.query };
  try {
    await writeFile(join(directory, file), contents);
    await work({ pool, directory, statements, writes });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

for (const [name, saved, current] of [
  ["LF checksum with CRLF checkout", sql, sql.replaceAll("\n", "\r\n")],
  ["legacy CRLF checksum with LF checkout", sql.replaceAll("\n", "\r\n"), sql]
]) {
  test(`completed migrations accept ${name} without replaying SQL or rewriting history`, async () => {
    await fixture(current, { checksum: digest(saved), status: "DONE" }, async ({ pool, directory, statements, writes }) => {
      await migrate(pool, directory);
      await assertMigrated(pool, directory);
      assert.deepEqual(statements, []);
      assert.deepEqual(writes, []);
    });
  });
}

test("new migration checksums use LF regardless of checkout format", async () => {
  await fixture(sql.replaceAll("\n", "\r\n"), null, async ({ pool, directory, statements, writes }) => {
    await migrate(pool, directory);
    assert.equal(writes[0].values[1], digest(sql));
    assert.equal(statements.length, 1);
    assert.match(writes[1].statement, /status = 'DONE'/u);
  });
});

for (const [name, contents, status] of [
  ["changed SQL", sql.replace("id INT", "id BIGINT"), "DONE"],
  ["interrupted migration", sql, "STARTED"]
]) {
  test(`${name} remains blocked by both migration and startup checks`, async () => {
    await fixture(contents, { checksum: digest(sql), status }, async ({ pool, directory, statements, writes }) => {
      await assert.rejects(migrate(pool, directory), /changed or was interrupted/u);
      await assert.rejects(assertMigrated(pool, directory), /migrations are missing/u);
      assert.deepEqual(statements, []);
      assert.deepEqual(writes, []);
    });
  });
}
