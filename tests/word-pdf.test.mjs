import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createWordPdfConverter, convertWordToPdf } from "../server/lib/word-pdf.mjs";
import * as wordPdf from "../server/lib/word-pdf.mjs";

const DOCX = Buffer.from("synthetic filled DOCX bytes");
const PDF = Buffer.from("%PDF-1.7\nsynthetic office export\n%%EOF\n");

test("runtime conversion deadline allows measured cold starts and rejects unbounded configuration", () => {
  assert.equal(typeof wordPdf.wordPdfTimeout, "function");
  assert.equal(wordPdf.wordPdfTimeout({}), 60_000);
  assert.equal(wordPdf.wordPdfTimeout({ WORD_PDF_TIMEOUT_MS: "90000" }), 90_000);
  for (const value of ["", "0", "4999", "120001", "Infinity", "1e5", "60000ms"])
    assert.throws(() => wordPdf.wordPdfTimeout({ WORD_PDF_TIMEOUT_MS: value }), /WORD_PDF_TIMEOUT_MS/u);
  assert.throws(() => createWordPdfConverter({ timeoutMs: 120_001 }), TypeError);
});

test("default conversion runner receives a bounded sixty-second conversion deadline", async () => {
  let deadline;
  const converter = createWordPdfConverter({ runner: async ({ action, outputPath, timeoutMs }) => {
    if (action !== "convert") return;
    deadline = timeoutMs;
    await writeFile(outputPath, PDF, { flag: "wx" });
  } });
  assert.deepEqual(await converter(DOCX), PDF);
  assert.equal(deadline, 60_000);
});

test("converter prepares a private job, passes only paths to runner, returns bounded PDF bytes and cleans up", async () => {
  const parent = await mkdtemp(join(tmpdir(), "word-pdf-test-"));
  const actions = [];
  const converter = createWordPdfConverter({ tempDirectory: parent, wordPath: "C:\\Office\\WINWORD.EXE",
    runner: async context => {
      actions.push({ action: context.action, jobDirectory: context.jobDirectory });
      if (context.action === "convert") {
        assert.deepEqual(await readFile(context.inputPath), DOCX);
        await writeFile(context.outputPath, PDF, { flag: "wx" });
      }
    } });
  try {
    assert.deepEqual(await converter(DOCX), PDF);
    assert.deepEqual(actions.map(item => item.action), ["prepare", "convert"]);
    assert.ok(actions[0].jobDirectory.startsWith(parent));
    assert.equal(new Set(actions.map(item => item.jobDirectory)).size, 1);
    assert.deepEqual(await readdir(parent), [], "job files are removed after conversion");
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("invalid input and invalid converter output fail closed with stable error codes", async () => {
  const converter = createWordPdfConverter({ runner: async ({ action, outputPath }) => {
    if (action === "convert") await writeFile(outputPath, Buffer.from("not a PDF"), { flag: "wx" });
  } });
  await assert.rejects(converter("not a DOCX"), error => error.code === "WORD_PDF_INVALID_INPUT");
  await assert.rejects(converter(DOCX), error => error.code === "WORD_PDF_INVALID_OUTPUT");
});

test("uploaded letterhead bytes and checksum reach only the prepared private conversion job", async () => {
  const { createHash } = await import("node:crypto");
  const source = Buffer.from("synthetic private letterhead source");
  const input = Buffer.from(DOCX);
  Object.defineProperty(input, "letterheadSource", { value: source });
  let directory;
  const convert = createWordPdfConverter({ runner: async context => {
    directory = context.jobDirectory;
    if (context.action === "prepare") {
      assert.deepEqual(await readdir(directory), []);
    } else if (context.action === "convert") {
      assert.deepEqual(await readFile(join(directory, "letterhead-source.docx")), source);
      assert.equal(await readFile(join(directory, "letterhead-source.sha256"), "utf8"), createHash("sha256").update(source).digest("hex"));
      await writeFile(context.outputPath, PDF, { flag: "wx" });
    }
  } });
  assert.deepEqual(await convert(input), PDF);
  await assert.rejects(readFile(join(directory, "letterhead-source.docx")), { code: "ENOENT" });
});

test("a hanging Office runner times out, is cleaned up, and reports no input content", async () => {
  const parent = await mkdtemp(join(tmpdir(), "word-pdf-timeout-test-"));
  let cleanupCalled = false;
  const converter = createWordPdfConverter({ tempDirectory: parent, timeoutMs: 20,
    runner: async ({ action }) => {
      if (action === "convert") await new Promise(() => {});
      if (action === "cleanup") cleanupCalled = true;
    } });
  try {
    await assert.rejects(converter(DOCX), error => error.code === "WORD_PDF_TIMEOUT");
    assert.equal(cleanupCalled, true);
    assert.deepEqual(await readdir(parent), []);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("queue runs at concurrency one and rejects jobs beyond its bounded wait queue", async () => {
  const parent = await mkdtemp(join(tmpdir(), "word-pdf-queue-test-"));
  let running = 0;
  let maximumRunning = 0;
  let releaseFirst;
  let firstStarted;
  const started = new Promise(resolve => { firstStarted = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  let convertCount = 0;
  const converter = createWordPdfConverter({ tempDirectory: parent, maxQueue: 1,
    runner: async ({ action, outputPath }) => {
      if (action !== "convert") return;
      convertCount += 1;
      running += 1;
      maximumRunning = Math.max(maximumRunning, running);
      if (convertCount === 1) firstStarted();
      if (convertCount === 1) await firstGate;
      await writeFile(outputPath, PDF, { flag: "wx" });
      running -= 1;
    } });
  try {
    const first = converter(DOCX);
    await started;
    const second = converter(DOCX);
    await assert.rejects(converter(DOCX), error => error.code === "WORD_PDF_QUEUE_FULL");
    releaseFirst();
    assert.deepEqual(await first, PDF);
    assert.deepEqual(await second, PDF);
    assert.equal(maximumRunning, 1);
    assert.deepEqual(await readdir(parent), []);
  } finally {
    releaseFirst();
    await rm(parent, { recursive: true, force: true });
  }
});

test("the default queue does not let a request wait behind a slow conversion", async () => {
  const parent = await mkdtemp(join(tmpdir(), "word-pdf-no-queue-test-"));
  let release;
  let startedResolve;
  const started = new Promise(resolve => { startedResolve = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const converter = createWordPdfConverter({ tempDirectory: parent,
    runner: async ({ action, outputPath }) => {
      if (action !== "convert") return;
      calls += 1;
      startedResolve();
      await gate;
      await writeFile(outputPath, PDF, { flag: "wx" });
    } });
  try {
    const first = converter(DOCX);
    await started;
    await assert.rejects(converter(DOCX), error => error.code === "WORD_PDF_QUEUE_FULL");
    release();
    assert.deepEqual(await first, PDF);
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(parent), []);
  } finally {
    release();
    await rm(parent, { recursive: true, force: true });
  }
});

test("runner failures are normalized and never leak process output or document data", async () => {
  const converter = createWordPdfConverter({ runner: async ({ action }) => {
    if (action === "convert") throw new Error("private user content appeared in process output");
  } });
  await assert.rejects(converter(DOCX), error => {
    assert.equal(error.code, "WORD_PDF_CONVERSION_FAILED");
    assert.equal(error.message.includes("private user content"), false);
    return true;
  });
});

test("the next conversion can start immediately after success or failure without a false busy error", async () => {
  let fail = true;
  const converter = createWordPdfConverter({ runner: async ({ action, outputPath }) => {
    if (action !== "convert") return;
    if (fail) { fail = false; throw new Error("synthetic conversion failure"); }
    await writeFile(outputPath, PDF, { flag: "wx" });
  } });
  await assert.rejects(converter(DOCX), { code: "WORD_PDF_CONVERSION_FAILED" });
  for (let index = 0; index < 3; index += 1) assert.deepEqual(await converter(DOCX), PDF);
});

test("optional installed Word integration exports a ministry DOCX to PDF", {
  skip: process.platform !== "win32" || process.env.WORD_PDF_INTEGRATION !== "1"
}, async () => {
  const { prepareMinistryDocx } = await import("../server/lib/ministry-paper.mjs");
  const { docx } = await prepareMinistryDocx({ templateKey: "visa-attestation", reference: "DEM-999999",
    issuedAt: "2026-10-19", employeeGivenName: "Synthetic", employeeFamilyName: "Employee",
    grade: "Ingenieur", employmentStart: "2020-01-02" });
  const pdf = await convertWordToPdf(docx);
  assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
});
