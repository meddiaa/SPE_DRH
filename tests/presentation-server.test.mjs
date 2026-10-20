import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import test from "node:test";
import { createPresentationServer } from "./support/presentation-server.mjs";

test("presentation serves the dashboard client without database or authentication APIs", async () => {
  await assert.rejects(createPresentationServer({ host: "0.0.0.0" }), /loopback/u);
  const server = await createPresentationServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(base);
    const html = await home.text();
    assert.equal(home.status, 200);
    assert.match(html, /src="src\/presentation\/main\.js"/u);
    assert.doesNotMatch(html, /src="src\/main\.js"/u);
    assert.equal(home.headers.get("cache-control"), "no-store");
    assert.equal((await fetch(`${base}/src/presentation/main.js`)).status, 200);
    assert.equal((await fetch(`${base}/src/presentation/state.js`)).status, 200);
    assert.equal((await fetch(`${base}/src/presentation/career-registry.js`)).status, 200);
    assert.equal((await fetch(`${base}/api/auth/session`)).status, 404);
    assert.equal((await fetch(`${base}/api/admin/users`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${base}/server/server.mjs`)).status, 404);
    const invalidHostStatus = await new Promise((resolve, reject) => {
      const request = httpRequest(base, { headers: { Host: "example.com" } }, response => {
        response.resume();
        resolve(response.statusCode);
      });
      request.on("error", reject);
      request.end();
    });
    assert.equal(invalidHostStatus, 421);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
