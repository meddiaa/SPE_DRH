import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { databaseConfig, openDatabase } from "../server/db/mysql.mjs";

const env = { DB_NAME: "unit_fixture", DB_USER: "fixture_user", DB_PASSWORD: "fixture_not_a_real_secret" };
test("local database defaults disable plaintext authentication plugins and compression", () => {
  const config = databaseConfig(env);
  assert.equal(config.enableCleartextPlugin, false);
  assert.equal(config.compress, false);
  assert.equal(config.connectionLimit, 10);
  assert.equal(config.waitForConnections, true);
  assert.equal(config.queueLimit, 100);
  assert.equal(config.connectTimeout, 10_000);
});
test("remote database credentials cannot be sent without verified TLS", async () => {
  assert.throws(() => databaseConfig({ ...env, DB_HOST: "db.example.test" }), /TLS/u);
  await assert.rejects(openDatabase({ host: "db.example.test", user: "fixture", password: "fixture", ssl: { rejectUnauthorized: false } }), /TLS/u);
});
test("a configured database CA is loaded without disabling certificate or hostname checks", async () => {
  const directory = await mkdtemp(join(tmpdir(), "drh-ca-test-"));
  try {
    const file = join(directory, "fixture-ca.pem");
    await writeFile(file, "UNIT FIXTURE CA");
    const config = databaseConfig({ ...env, DB_HOST: "db.example.test", DB_TLS_CA_FILE: file });
    assert.equal(config.ssl.ca, "UNIT FIXTURE CA");
    assert.equal(config.ssl.rejectUnauthorized, true);
    assert.equal(config.ssl.verifyIdentity, true);
  } finally {
    await rm(directory, { recursive: true });
  }
});
