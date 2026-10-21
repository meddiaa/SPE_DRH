import assert from "node:assert/strict";
import test from "node:test";
import { saveCareerRecord } from "../server/db/career-records.mjs";
import { saveCareerHistory } from "../server/db/career-history.mjs";
import { saveCareerSupplement } from "../server/db/career-supplements.mjs";
import { publishCareerReferenceSnapshot } from "../server/db/career-references.mjs";
import { recordCareerDecision } from "../server/db/careers.mjs";
import { exportCareerRegister, printCareerDossier } from "../server/db/career-exports.mjs";
import { workbookCareerReferences } from "../src/features/hr/career-workbook-logic.js";

const writers = [
  ["civil record", saveCareerRecord, { section: "civil", employeeId: 12, data: {}, expectedVersion: 0 }],
  ["career history", saveCareerHistory, { employeeId: 12, kind: "rank", data: {}, expectedCivilVersion: 1 }],
  ["career supplement", saveCareerSupplement, { employeeId: 12, kind: "training", data: {}, expectedCivilVersion: 1 }],
  ["career references", publishCareerReferenceSnapshot, { actorUserId: 9, expectedVersion: 1,
    data: workbookCareerReferences, source: "hr-correction", reason: "Correct reference", effectiveFrom: "2026-01-01" }],
  ["career decision", recordCareerDecision, { employeeId: 12, decision: {} }],
  ["career export", exportCareerRegister, { section: "civil", lang: "fr" }],
  ["career print", printCareerDossier, { employeeId: 12, lang: "fr" }]
];

for (const [name, save, input] of writers) {
  test(`${name} refuses revoked authorization before reading personnel data`, async () => {
    const operations = [];
    const db = {
      async beginTransaction() { operations.push("begin"); },
      async execute(sql) { operations.push("query"); return [sql.startsWith("SELECT COUNT") ? [{ total: 501 }] : []]; },
      async commit() { operations.push("commit"); },
      async rollback() { operations.push("rollback"); },
      release() { operations.push("release"); }
    };
    const result = await save({ async getConnection() { return db; } }, { ...input, userId: 9,
      authorize: async connection => { assert.equal(connection, db); operations.push("authorize"); return false; }
    }, {});
    assert.equal(result.status, 403);
    assert.deepEqual(operations, ["begin", "authorize", "commit", "release"]);
  });
}
