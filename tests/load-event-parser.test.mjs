import test from "node:test";
import assert from "node:assert/strict";
import { PDF_JOB_EVENT_PREFIX, parsePdfJobEvents } from "../scripts/load/job-events.mjs";

const expectedJobs = [
  { id: 41, kind: "document" },
  { id: 42, kind: "leave" }
];

function eventsFor(job, jobId = `paper-${job.id}`) {
  const accepted = { event: "accepted", id: jobId, requestId: job.id, kind: job.kind,
    status: "queued", attempts: 0 };
  const terminal = { event: "terminal", id: jobId, requestId: job.id, kind: job.kind,
    status: "succeeded", attempts: 1, startedAt: "2026-10-21T12:00:00.000Z",
    completedAt: "2026-10-21T12:00:01.000Z" };
  return [accepted, terminal];
}

const line = event => `${PDF_JOB_EVENT_PREFIX}${JSON.stringify(event)}`;
const completeLog = () => ["ordinary k6 output", ...expectedJobs.flatMap(job => eventsFor(job).map(line))].join("\n");

test("parses exact accepted and terminal job events while ignoring ordinary k6 logs", () => {
  const parsed = parsePdfJobEvents(completeLog(), expectedJobs);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.acceptedPdfJobs.map(({ requestId, kind }) => ({ requestId, kind })),
    expectedJobs.map(({ id, kind }) => ({ requestId: id, kind })));
  assert.deepEqual(parsed.terminalPdfJobs.map(({ requestId, kind, status }) => ({ requestId, kind, status })),
    expectedJobs.map(({ id, kind }) => ({ requestId: id, kind, status: "succeeded" })));
});

test("malformed prefixed events fail closed", () => {
  const parsed = parsePdfJobEvents(`${completeLog()}\n${PDF_JOB_EVENT_PREFIX}{broken`, expectedJobs);
  assert.equal(parsed.valid, false);
  assert.ok(parsed.failures.includes("event-json"));
});

test("duplicate admission or terminal events fail closed", () => {
  const [accepted, terminal] = eventsFor(expectedJobs[0]);
  const parsed = parsePdfJobEvents([completeLog(), line(accepted), line(terminal)].join("\n"), expectedJobs);
  assert.equal(parsed.valid, false);
  assert.ok(parsed.failures.includes("duplicate-event"));
});

test("events with unrecognized fields or jobs outside the phase fail closed", () => {
  const [accepted] = eventsFor(expectedJobs[0]);
  const unsafe = { ...accepted, cookie: "must-not-be-logged" };
  const unknown = { ...accepted, requestId: 99 };
  const parsed = parsePdfJobEvents([completeLog(), line(unsafe), line(unknown)].join("\n"), expectedJobs);
  assert.equal(parsed.valid, false);
  assert.ok(parsed.failures.includes("event-shape"));
  assert.ok(parsed.failures.includes("unexpected-request"));
});

test("missing events and mismatched terminal identity fail closed", () => {
  const [accepted, terminal] = eventsFor(expectedJobs[0]);
  const mismatchedTerminal = { ...terminal, id: "another-job" };
  const parsed = parsePdfJobEvents([line(accepted), line(mismatchedTerminal)].join("\n"), expectedJobs);
  assert.equal(parsed.valid, false);
  assert.deepEqual(new Set(parsed.failures), new Set(["event-identity", "missing-event"]));
});
