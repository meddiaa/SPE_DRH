import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, access } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createStaticHandler } from "../server/static.mjs";

test("the standalone no-login server and launch command are retired", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.scripts.present, undefined);
  for (const file of ["server/presentation.mjs", "presentation.html"]) {
    await assert.rejects(access(new URL(`../${file}`, import.meta.url)), { code: "ENOENT" });
  }
});

test("the normal portal cannot serve the no-login presentation entry point", async () => {
  const serve = createStaticHandler(fileURLToPath(new URL("../", import.meta.url)), async () => null);
  const server = createServer((request, response) => {
    void serve(request, response, new URL(request.url, "http://localhost").pathname);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ["/src/presentation/main.js", "/presentation.html", "/server/presentation.mjs", "/tests/support/presentation-server.mjs"]) {
      assert.equal((await fetch(`${base}${path}`)).status, 404, path);
    }
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/src/main.js`)).status, 200);
    assert.equal((await fetch(`${base}/hr`, { redirect: "manual" })).status, 302);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
