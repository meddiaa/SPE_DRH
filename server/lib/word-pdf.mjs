import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { letterheadUploadMaxBytes } from "../../src/shared/document-letterhead.js";
import { mkdtemp, lstat, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WORD_PDF_ERROR_CODES = Object.freeze({
  INVALID_INPUT: "WORD_PDF_INVALID_INPUT",
  QUEUE_FULL: "WORD_PDF_QUEUE_FULL",
  CONVERTER_UNAVAILABLE: "WORD_PDF_CONVERTER_UNAVAILABLE",
  CONVERSION_FAILED: "WORD_PDF_CONVERSION_FAILED",
  TIMEOUT: "WORD_PDF_TIMEOUT",
  INVALID_OUTPUT: "WORD_PDF_INVALID_OUTPUT",
  CLEANUP_FAILED: "WORD_PDF_CLEANUP_FAILED"
});

const SCRIPT_PATH = fileURLToPath(new URL("./word-to-pdf.ps1", import.meta.url));
const DEFAULT_WORD_PATH = "C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE";
const MAX_DOCX_BYTES = 24 * 1024 * 1024;
const DEFAULT_MAX_PDF_BYTES = 10 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 120_000;
const PREPARE_TIMEOUT_MS = 5_000;
const CLEANUP_TIMEOUT_MS = 5_000;

export function wordPdfTimeout(env = process.env) {
  const value = env.WORD_PDF_TIMEOUT_MS;
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (!/^[0-9]+$/u.test(value) || Number(value) < 5_000 || Number(value) > MAX_TIMEOUT_MS) {
    throw new TypeError("WORD_PDF_TIMEOUT_MS must be an integer between 5000 and 120000");
  }
  return Number(value);
}

function codedError(code, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function safeEnvironment(source = process.env) {
  const allowed = ["SystemRoot", "WINDIR", "TEMP", "TMP", "PATH", "PATHEXT", "COMSPEC", "PSModulePath",
    "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "USERNAME", "USERDOMAIN",
    "LOGONSERVER", "ProgramFiles", "ProgramFiles(x86)", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"];
  return Object.fromEntries(allowed.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
}

function spawnPowerShell({ action, jobDirectory, tempRoot, wordPath, timeoutMs }) {
  if (process.platform !== "win32") {
    return Promise.reject(codedError(WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE, "Microsoft Word conversion is unavailable"));
  }
  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT_PATH,
        "-Action", action, "-JobDirectory", jobDirectory, "-TempRoot", tempRoot, "-WordPath", wordPath], {
        cwd: jobDirectory, env: safeEnvironment(), shell: false, windowsHide: true, stdio: "ignore"
      });
    } catch (error) {
      reject(codedError(WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE, "Microsoft Word conversion is unavailable", error));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch { /* child may already have exited */ }
      reject(codedError(WORD_PDF_ERROR_CODES.TIMEOUT, "Microsoft Word conversion timed out"));
    }, timeoutMs);
    child.once("error", error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(codedError(WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE, "Microsoft Word conversion is unavailable", error));
    });
    child.once("close", code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolvePromise();
      else reject(codedError(WORD_PDF_ERROR_CODES.CONVERSION_FAILED, "Microsoft Word could not convert this paper"));
    });
  });
}

async function defaultRunner({ action, jobDirectory, tempRoot, wordPath, timeoutMs }) {
  return spawnPowerShell({ action, jobDirectory, tempRoot, wordPath, timeoutMs });
}

async function removeOwnedJob(jobDirectory, tempRoot) {
  const root = await realpath(tempRoot);
  const info = await lstat(jobDirectory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw codedError(WORD_PDF_ERROR_CODES.CLEANUP_FAILED, "Conversion job cleanup failed");
  const actual = await realpath(jobDirectory);
  if (dirname(actual) !== root || !basename(actual).startsWith("spe-word-pdf-")) {
    throw codedError(WORD_PDF_ERROR_CODES.CLEANUP_FAILED, "Conversion job cleanup failed");
  }
  await rm(actual, { recursive: true, force: false, maxRetries: 2, retryDelay: 50 });
}

export function createWordPdfConverter({ runner = defaultRunner, tempDirectory = tmpdir(),
  wordPath = DEFAULT_WORD_PATH, timeoutMs = DEFAULT_TIMEOUT_MS, maxQueue = 0,
  maxPdfBytes = DEFAULT_MAX_PDF_BYTES } = {}) {
  if (typeof runner !== "function" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS ||
      !Number.isSafeInteger(maxQueue) || maxQueue < 0 || !Number.isSafeInteger(maxPdfBytes) || maxPdfBytes < 8 ||
      typeof tempDirectory !== "string" || !isAbsolute(tempDirectory) || typeof wordPath !== "string" || !isAbsolute(wordPath)) {
    throw new TypeError("Invalid Word PDF converter configuration");
  }
  const tempRoot = resolve(tempDirectory);
  const queue = [];
  let active = false;

  async function processJob(buffer, letterheadSource) {
    let jobDirectory;
    try {
      jobDirectory = await mkdtemp(join(tempRoot, "spe-word-pdf-"));
      const actualDirectory = await realpath(jobDirectory);
      const actualRoot = await realpath(tempRoot);
      if (dirname(actualDirectory) !== actualRoot || !basename(actualDirectory).startsWith("spe-word-pdf-")) {
        throw codedError(WORD_PDF_ERROR_CODES.CLEANUP_FAILED, "Conversion job directory is invalid");
      }
      const inputPath = join(actualDirectory, "filled.docx");
      const outputPath = join(actualDirectory, "paper.pdf");
      const run = (action, waitMs) => {
        let timer;
        return Promise.race([Promise.resolve().then(() => runner({ action, jobDirectory: actualDirectory, tempRoot: actualRoot,
          inputPath, outputPath, wordPath, scriptPath: SCRIPT_PATH, timeoutMs: waitMs })),
        new Promise((_, reject) => { timer = setTimeout(() => reject(
          codedError(WORD_PDF_ERROR_CODES.TIMEOUT, "Microsoft Word conversion timed out")), waitMs); })])
          .finally(() => clearTimeout(timer));
      };

      try {
        await run("prepare", PREPARE_TIMEOUT_MS);
      } catch (error) {
        if (error?.code === WORD_PDF_ERROR_CODES.TIMEOUT) throw error;
        throw codedError(error?.code === WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE ?
          WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE : WORD_PDF_ERROR_CODES.CONVERSION_FAILED,
        error?.code === WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE ? "Microsoft Word conversion is unavailable" : "Microsoft Word conversion setup failed", error);
      }
      await writeFile(inputPath, buffer, { flag: "wx", mode: 0o600 });
      if (letterheadSource) {
        await writeFile(join(actualDirectory, "letterhead-source.docx"), letterheadSource, { flag: "wx", mode: 0o600 });
        await writeFile(join(actualDirectory, "letterhead-source.sha256"), createHash("sha256").update(letterheadSource).digest("hex"), { flag: "wx", mode: 0o600 });
      }
      try {
        await run("convert", timeoutMs);
      } catch (error) {
        if (error?.code === WORD_PDF_ERROR_CODES.TIMEOUT) {
          try { await run("cleanup", CLEANUP_TIMEOUT_MS); } catch { /* cleanup stays scoped to this random private job */ }
          throw codedError(WORD_PDF_ERROR_CODES.TIMEOUT, "Microsoft Word conversion timed out", error);
        }
        throw codedError(error?.code === WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE ?
          WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE : WORD_PDF_ERROR_CODES.CONVERSION_FAILED,
        error?.code === WORD_PDF_ERROR_CODES.CONVERTER_UNAVAILABLE ? "Microsoft Word conversion is unavailable" : "Microsoft Word could not convert this paper", error);
      }
      const outputInfo = await stat(outputPath).catch(() => null);
      if (!outputInfo?.isFile() || outputInfo.size < 8 || outputInfo.size > maxPdfBytes) {
        throw codedError(WORD_PDF_ERROR_CODES.INVALID_OUTPUT, "Microsoft Word produced an invalid PDF");
      }
      const pdf = await readFile(outputPath);
      if (pdf.length !== outputInfo.size || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
        throw codedError(WORD_PDF_ERROR_CODES.INVALID_OUTPUT, "Microsoft Word produced an invalid PDF");
      }
      return pdf;
    } catch (error) {
      if (error?.code?.startsWith("WORD_PDF_")) throw error;
      throw codedError(WORD_PDF_ERROR_CODES.CONVERSION_FAILED, "Microsoft Word could not convert this paper", error);
    } finally {
      if (jobDirectory) {
        try { await removeOwnedJob(jobDirectory, tempRoot); }
        catch (error) { throw codedError(WORD_PDF_ERROR_CODES.CLEANUP_FAILED, "Conversion job cleanup failed", error); }
      }
    }
  }

  function pump() {
    if (active || !queue.length) return;
    active = true;
    const job = queue.shift();
    const finish = settle => {
      active = false;
      settle();
      pump();
    };
    processJob(job.buffer, job.letterheadSource).then(value => finish(() => job.resolve(value)), error => finish(() => job.reject(error)));
  }

  return function convertWordToPdf(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > MAX_DOCX_BYTES) {
      return Promise.reject(codedError(WORD_PDF_ERROR_CODES.INVALID_INPUT, "The filled Word paper is invalid"));
    }
    if (buffer.letterheadSource !== undefined && (!Buffer.isBuffer(buffer.letterheadSource) || buffer.letterheadSource.length < 22 || buffer.letterheadSource.length > letterheadUploadMaxBytes)) {
      return Promise.reject(codedError(WORD_PDF_ERROR_CODES.INVALID_INPUT, "The letterhead source is invalid"));
    }
    if (active && queue.length >= maxQueue) {
      return Promise.reject(codedError(WORD_PDF_ERROR_CODES.QUEUE_FULL, "The paper conversion queue is busy"));
    }
    return new Promise((resolvePromise, reject) => {
      queue.push({ buffer: Buffer.from(buffer), letterheadSource: buffer.letterheadSource ? Buffer.from(buffer.letterheadSource) : null, resolve: resolvePromise, reject });
      pump();
    });
  };
}

export const convertWordToPdf = createWordPdfConverter({ timeoutMs: wordPdfTimeout() });
