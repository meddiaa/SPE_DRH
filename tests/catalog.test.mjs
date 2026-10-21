import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listDocumentTypes, listLeaveTypes } from "../server/db/catalog.mjs";
import { migrate } from "../server/db/migrate.mjs";

const migration = new URL("../database/migrations/014_ministry_document_catalog.sql", import.meta.url);

test("document catalog exposes template metadata and tolerates invalid optional fields", async () => {
  let query;
  const db = { async query(statement) {
    query = statement;
    return [[{ type_id: "workVisaAttestation", kind: "attestation", name_fr: "Attestation de travail pour visa",
      name_en: "Employment attestation for visa", name_ar: "شهادة عمل لطلب التأشيرة", active: 1,
      template_key: "visa-attestation", template_review_required: 0,
      request_fields: '[{"key":"purpose","labelKey":"paperPurpose","type":"text","required":false}]' },
    { type_id: "custom", kind: "autre", name_fr: "Document personnalisé", name_en: "Custom document",
      name_ar: "وثيقة مخصصة", active: 1, template_key: null, template_review_required: 0,
      request_fields: "not-json" }]];
  } };

  const types = await listDocumentTypes(db);
  assert.match(query, /ORDER BY created_at DESC, type_id DESC/u);
  assert.equal(types[0].templateKey, "visa-attestation");
  assert.deepEqual(types[0].requestFields, [{ key: "purpose", labelKey: "paperPurpose", type: "text", required: false }]);
  assert.equal(types[1].templateKey, null);
  assert.deepEqual(types[1].requestFields, []);
});

test("leave catalog exposes advisory durations, request fields, and shared annual balance key", async () => {
  const db = { async query(statement) {
    assert.match(statement, /LEFT JOIN leave_type_catalog bc ON bc\.leave_type_id = c\.balance_type_id/u);
    return [[{ type_id: "ministryAnnualAbroad", name: "Congé annuel hors du territoire national",
      name_en: "Annual leave outside the national territory", name_ar: "عطلة سنوية صالحة خارج التراب الوطني",
      default_days: null, active: 1, requires_balance: 1, template_key: "annual-leave-abroad",
      template_review_required: 0, request_fields: null, balance_type_key: "ministryAnnual" },
    { type_id: "ministryMaternity", name: "Congé de maternité", name_en: "Maternity leave", name_ar: "عطلة أمومة",
      default_days: null, active: 1, requires_balance: 0, template_key: "maternity-leave",
      template_review_required: 1, request_fields: "invalid", balance_type_key: null }]];
  } };

  const types = await listLeaveTypes(db);
  assert.equal(types[0].defaultDays, null);
  assert.equal(types[0].requiresBalance, true);
  assert.equal(types[0].balanceGroup, "ministryAnnual");
  assert.equal(types[1].templateReviewRequired, true);
  assert.deepEqual(types[1].requestFields, []);
  assert.equal(types[1].balanceGroup, null);
});

test("ministry migration adds template metadata and retires only the three legacy demo document types", async () => {
  const sql = await readFile(migration, "utf8");
  assert.match(sql, /ADD COLUMN template_key VARCHAR\(100\) NULL/u);
  assert.match(sql, /UPDATE document_catalog_types SET active = FALSE[\s\S]*?WHERE type_id IN \('workCertificate', 'salaryCertificate', 'employmentCertificate'\)/u);
  assert.doesNotMatch(sql, /DELETE\s+FROM\s+(?:document_catalog_types|document_requests|documents|leave_types|leave_requests)/iu);
  for (const id of ["formerWorkCertificate", "workVisaAttestation", "employmentDeclaration", "installationMinutes",
    "ministryAnnual", "ministryAnnualAbroad", "ministryExceptional", "ministryBirth", "ministryCircumcision",
    "ministryMarriage", "ministryDeath", "ministryMaternity", "ministrySick"]) {
    assert.ok(sql.includes(id), `migration should seed ${id}`);
  }
  assert.match(sql, /Migration 014 installed ministry document and leave catalog templates/u);
  assert.match(sql, /JSON_OBJECT\('retiredDocumentTypes'/u);
  assert.match(sql, /JOIN leave_types leave_row ON leave_row\.description = seed\.source_marker/u);
  assert.match(sql, /LEFT JOIN leave_types balance ON balance\.description = 'ministry-template-v1:ministryAnnual'/u);
  assert.doesNotMatch(sql, /leave_types (?:leave_row|annual|abroad) ON [^\n]*\.name =/u);
});

test("ministry catalog migration is applied once and remains present on a fresh migration history", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ministry-catalog-migration-"));
  const file = "014_ministry_document_catalog.sql";
  const sql = await readFile(migration, "utf8");
  const statements = [];
  const applied = [];
  const connection = {
    async query(statement) {
      if (statement === "SELECT DATABASE() AS name") return [[{ name: "fixture" }]];
      if (statement === "SHOW TABLES") return [[{ table: "schema_migrations" }]];
      if (statement.startsWith("SELECT version, checksum, status")) return [applied];
      if (!statement.startsWith("CREATE TABLE IF NOT EXISTS schema_migrations")) statements.push(statement);
      return [[]];
    },
    async execute(statement, values) {
      if (statement.startsWith("SELECT GET_LOCK")) return [[{ acquired: 1 }]];
      if (statement.startsWith("INSERT INTO schema_migrations")) {
        applied.push({ version: values[0], checksum: values[1], status: "STARTED" });
      } else if (statement.startsWith("UPDATE schema_migrations SET status = 'DONE'")) {
        const row = applied.find(item => item.version === values[0]);
        row.status = "DONE";
      }
      return [[]];
    },
    release() {}
  };
  const pool = { getConnection: async () => connection };
  try {
    await writeFile(join(directory, file), sql);
    await migrate(pool, directory);
    const firstRun = [...statements];
    assert.ok(firstRun.some(statement => statement.includes("ministryAnnualAbroad")));
    assert.equal(applied.length, 1);
    assert.equal(applied[0].status, "DONE");

    await migrate(pool, directory);
    assert.deepEqual(statements, firstRun);
    assert.equal(applied.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
