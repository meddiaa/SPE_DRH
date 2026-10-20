import assert from "node:assert/strict";
import test from "node:test";
import { createAuthFeature } from "../server/features/auth.mjs";
import { cookieString, newToken } from "../server/lib/crypto.mjs";

const recorder = () => ({ headers: {}, status: 0, body: "",
  getHeader(name) { return this.headers[name]; },
  setHeader(name, value) { this.headers[name] = value; },
  writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
  end(body) { this.body = body || ""; }
});

test("authentication cookies require HTTPS except on the local development connection", async t => {
  const auth = await createAuthFeature({ logger() {}, db: {
    execute() { throw new Error("An anonymous transport check must not read personnel data"); }
  } });
  try {
    for (const [name, encrypted, remoteAddress, status, secure] of [
      ["TLS", true, "192.0.2.1", 401, true],
      ["local IPv4 HTTP", false, "127.0.0.1", 401, false],
      ["local IPv6 HTTP", false, "::1", 401, false],
      ["remote HTTP with a spoofed forwarding header", false, "192.0.2.1", 403, null],
      ["unknown transport", false, undefined, 403, null]
    ]) {
      await t.test(name, async () => {
        const response = recorder();
        await auth.handle({ method: "GET", url: "/api/auth/session",
          headers: { "x-forwarded-proto": "https" }, socket: { encrypted, remoteAddress } }, response, "/api/auth/session");
        assert.equal(response.status, status);
        const cookies = response.headers["Set-Cookie"] || [];
        if (secure === null) { assert.deepEqual(cookies, []); return; }
        assert.equal(cookies.length, 1);
        assert.match(cookies[0], /; HttpOnly(?:;|$)/u);
        assert.match(cookies[0], /; SameSite=Strict(?:;|$)/u);
        assert.equal(/; Secure(?:;|$)/u.test(cookies[0]), secure);
        assert.doesNotMatch(cookies[0], /; Domain=/u);
      });
    }
  } finally { auth.dispose(); }
});

test("cookie defaults protect opaque session tokens and never broaden their host scope", () => {
  const token = newToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  const cookie = cookieString("portal_session", token, { maxAge: 14400 });
  for (const attribute of ["Path=/", "HttpOnly", "Secure", "SameSite=Strict", "Max-Age=14400"]) assert.ok(cookie.includes(attribute));
  assert.doesNotMatch(cookie, /Domain=/u);
});
