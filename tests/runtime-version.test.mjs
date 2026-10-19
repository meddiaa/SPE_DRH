import assert from "node:assert/strict";
import test from "node:test";
import { approvedRuntime } from "../scripts/check-runtime.mjs";

test("runtime baseline rejects the reviewed vulnerable runtime and unsupported release lines", () => {
  for (const version of ["24.12.0", "24.20.9", "22.22.0", "26.0.0", "24.21.0-preview", "unknown"]) assert.equal(approvedRuntime(version), false);
  for (const version of ["24.21.0", "v24.21.1", "24.22.0"]) assert.equal(approvedRuntime(version), true);
});
