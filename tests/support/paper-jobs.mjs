import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

// Synthetic integration fixtures only. Preserve the actual 202 admission
// contract and wait for a separately authorized status read to finish.
export async function waitForPaperJob(readJob, { timeoutMs = 15_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await readJob();
    assert.equal(response.status, 200, "authorized queue status remains readable");
    const { job } = response.body;
    assert.ok(job && ["queued", "running", "retrying", "succeeded", "failed"].includes(job.status));
    if (["succeeded", "failed"].includes(job.status)) return job;
    await setTimeout(40);
  }
  assert.fail("Synthetic paper generation did not settle before the test deadline");
}
