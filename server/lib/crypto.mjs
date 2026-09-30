import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const PASSWORD_HASH = Object.freeze({ N: 2 ** 17, r: 8, p: 1, keyLength: 64, maxmem: 256 * 1024 * 1024 });
const HASH_CONCURRENCY = 2;
const HASH_QUEUE_LIMIT = 16;

export function createPasswordHasher() {
  let active = 0;
  const waiting = [];

  return (password, salt) => new Promise((resolveHash, rejectHash) => {
    if (active >= HASH_CONCURRENCY && waiting.length >= HASH_QUEUE_LIMIT) {
      rejectHash(Object.assign(new Error("Password hashing is busy"), { code: "AUTH_BUSY" }));
      return;
    }

    const run = () => {
      active += 1;
      scrypt(password, salt, PASSWORD_HASH.keyLength, {
        N: PASSWORD_HASH.N,
        r: PASSWORD_HASH.r,
        p: PASSWORD_HASH.p,
        maxmem: PASSWORD_HASH.maxmem
      }, (error, derivedKey) => {
        active -= 1;
        if (error) rejectHash(error);
        else resolveHash(derivedKey);
        waiting.shift()?.();
      });
    };

    if (active < HASH_CONCURRENCY) run();
    else waiting.push(run);
  });
}

export function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("base64url");
}

export function encodePasswordHash(salt, hash) {
  return `scrypt-v1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function decodePasswordHash(value) {
  const match = typeof value === "string" && /^scrypt-v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{86})$/u.exec(value);
  return match ? { salt: Buffer.from(match[1], "base64url"), hash: Buffer.from(match[2], "base64url") } : null;
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

function isToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function safeTokenMatch(left, right) {
  if (!isToken(left) || !isToken(right)) return false;
  return timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function parseCookies(header) {
  const cookies = new Map();
  for (const segment of (header || "").split(";")) {
    const splitAt = segment.indexOf("=");
    if (splitAt < 1) continue;
    const name = segment.slice(0, splitAt).trim();
    const value = segment.slice(splitAt + 1).trim();
    const previous = cookies.get(name);
    cookies.set(name, previous === undefined ? value : null);
  }
  return cookies;
}

export function sessionCookieValue(cookies, name) {
  const token = cookies.get(name);
  return isToken(token) ? token : null;
}

export function cookieString(name, value, { secure, httpOnly = true, maxAge } = {}) {
  return [
    `${name}=${value}`,
    "Path=/",
    "SameSite=Strict",
    ...(httpOnly ? ["HttpOnly"] : []),
    ...(secure ? ["Secure"] : []),
    ...(maxAge === undefined ? [] : [`Max-Age=${maxAge}`])
  ].join("; ");
}

export function appendCookies(response, cookies) {
  const existing = response.getHeader("Set-Cookie");
  response.setHeader("Set-Cookie", [...(Array.isArray(existing) ? existing : existing ? [existing] : []), ...cookies]);
}
