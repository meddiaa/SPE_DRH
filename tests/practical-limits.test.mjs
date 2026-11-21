import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import { accountInputErrors, templateInputErrors } from "../src/shared/admin-management.js";
import { readSession } from "../server/db/sessions.mjs";
import { readDocxUpload } from "../server/lib/letterhead-upload.mjs";
import { saveProtectedPaper, readStoredPaper } from "../server/db/paper-data.mjs";
import { createHash, randomBytes } from "node:crypto";
import { createPersonnelProtection } from "../server/lib/personnel-protection.mjs";
import { buildAdminDocument } from "../server/lib/admin-document-template.mjs";

test("eight-character managed passwords are accepted without composition requirements", () => {
  const input = { username: "synthetic@example.test", employeeId: 7, expectedCivilVersion: 1, role: "employee" };
  for (const password of ["a".repeat(8), "simplepw", "two words"])
    assert.deepEqual(accountInputErrors({ ...input, password }), []);
  for (const password of ["a".repeat(7), "a".repeat(129), "ten\ncharacters"])
    assert.ok(accountInputErrors({ ...input, password }).includes("password"));
});

test("session reads bind a thirty-minute idle and eight-hour absolute deadline", async () => {
  let args;
  await readSession({ async execute(sql, values) { args = values; return [[]]; } }, "synthetic-hash");
  assert.deepEqual(args, ["synthetic-hash", 28800, 1800]);
});

test("document text accepts twelve thousand characters and still rejects unsafe tokens and overflow", () => {
  const template = { language: "ar", title: "Synthetic", body: "\u0645".repeat(12000) };
  assert.deepEqual(templateInputErrors(template), []);
  for (const body of ["x".repeat(12001), "{{password}}", "<script>unsafe</script>"])
    assert.ok(templateInputErrors({ ...template, body }).includes("body"));
});

test("DOCX transport accepts up to eight MiB but rejects larger uploads", async () => {
  const input = Buffer.alloc(8 * 1024 * 1024);
  const request = Readable.from([input]); request.headers = { "content-length": String(input.length) };
  assert.equal((await readDocxUpload(request)).value?.length, input.length);
  const overflow = Readable.from([input, Buffer.from([0])]); overflow.headers = {};
  assert.equal((await readDocxUpload(overflow)).error, 413);
});

test("issued PDF storage accepts five MiB while enforcing its new bound", async () => {
  const pdf = Buffer.alloc(5 * 1024 * 1024); pdf.write("%PDF-1.7");
  let encrypted = false, persisted = false;
  const protection = { encrypt(value) { encrypted = true; assert.equal(value.content, pdf.toString("base64")); return "protected-synthetic"; } };
  const db = { async execute() { persisted = true; return [{ insertId: 1 }]; } };
  await saveProtectedPaper(db, { employeeId: 1, documentId: 2, fileName: "synthetic.pdf", pdf, protection });
  assert.ok(encrypted && persisted);
  await assert.rejects(saveProtectedPaper(db, { employeeId: 1, documentId: 2, pdf: Buffer.alloc(pdf.length + 1), protection }));
});

test("larger issued PDFs survive encrypted storage and integrity-checked reading", async () => {
  const pdf = Buffer.alloc(2 * 1024 * 1024); pdf.write("%PDF-1.7");
  const protection = createPersonnelProtection({ PERSONNEL_ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  let stored;
  await saveProtectedPaper({ async execute(sql, values) { stored = values; } },
    { employeeId: 7, documentId: 11, fileName: "synthetic.pdf", pdf, protection });
  const row = { employee_id: 7, content: stored[4], protected_content: true, byte_length: pdf.length,
    file_name: "synthetic.pdf", mime_type: "application/pdf",
    sha256: createHash("sha256").update(pdf).digest() };
  const result = readStoredPaper(row, protection, 11);
  assert.deepEqual(result.content, pdf);
  assert.equal(result.fileName, "synthetic.pdf");
  assert.equal(result.mimeType, "application/pdf");
});

test("custom document rendering accepts PDF output above the previous one-MiB restriction", async () => {
  const pdf = Buffer.alloc(2 * 1024 * 1024); pdf.write("%PDF-1.7");
  const result = await buildAdminDocument({ language: "fr", title: "Synthetic", body: "Synthetic text", id: 1, version: 1 }, {}, { convert: async () => pdf });
  assert.equal(result.length, pdf.length);
});
