import { civilStatusFields } from "../../src/features/hr/civil-status-fields.js";
import { isValidCareerField, isValidNin } from "../../src/features/hr/career-field-validation.js";

const maxResponseBytes = 64 * 1024;
const tokenLifetimeMs = 55 * 60_000;
const unauthorized = Symbol("unauthorized");
const civilFields = new Map(civilStatusFields.map(field => [field.name, field]));
const identityNames = {
  firstNameAr: "pren_a", familyNameAr: "nom_a", firstNameLatin: "pren_f", familyNameLatin: "nom_f"
};
const optionalTextFields = {
  birthPlace: "lieu_nais", fatherFirstNameAr: "pren_pere", motherFirstNameAr: "pren_mere", motherFamilyNameAr: "nom_mere"
};

class CivilRegistryError extends Error {
  constructor(code) {
    super("Civil registry request failed");
    this.code = code;
  }
}

const invalidResponse = () => new CivilRegistryError("CIVIL_REGISTRY_INVALID_RESPONSE");
const unavailable = () => new CivilRegistryError("CIVIL_REGISTRY_UNAVAILABLE");

function checkedConfig({ baseUrl, username, password, sectorId = null }) {
  const url = typeof baseUrl === "string" ? URL.parse(baseUrl) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      typeof username !== "string" || !username.trim() || typeof password !== "string" || !password ||
      (sectorId !== null && typeof sectorId !== "string")) {
    throw new Error("Invalid civil registry configuration");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return { baseUrl: url.href, username, password, sectorId: sectorId?.trim() ? sectorId : null };
}

export function civilRegistryConfig(env = process.env) {
  if (!["1", "true"].includes(env.CIVIL_REGISTRY_ENABLED)) return null;
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("Civil registry requires TLS certificate verification");
  return checkedConfig({
    baseUrl: env.CIVIL_REGISTRY_BASE_URL,
    username: env.CIVIL_REGISTRY_USERNAME,
    password: env.CIVIL_REGISTRY_PASSWORD,
    sectorId: env.CIVIL_REGISTRY_SECTOR_ID
  });
}

function validateCivilField(name, value) {
  if (!value || !isValidCareerField(civilFields.get(name), value)) throw invalidResponse();
  return value;
}

function normalizedText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") throw invalidResponse();
  return value.normalize("NFC").trim();
}

function normalizeIdentity(payload, nin) {
  const identity = payload?.identite;
  if (!identity || typeof identity !== "object" || Array.isArray(identity) || identity.nin !== nin) throw invalidResponse();
  const date = typeof identity.d_nais === "string" && /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/u.exec(identity.d_nais);
  if (!date || date[3] === "0000") throw invalidResponse();

  const result = { nin, birthDate: validateCivilField("birthDate", `${date[3]}-${date[2]}-${date[1]}`) };
  for (const [name, source] of Object.entries(identityNames)) {
    result[name] = validateCivilField(name, normalizedText(identity[source]));
  }
  for (const [name, source] of Object.entries(optionalTextFields)) {
    const value = normalizedText(identity[source]);
    if (value) result[name] = validateCivilField(name, value);
  }

  if (identity.presume === true || identity.presume === "true") result.birthDateEstimated = "نعم";
  if (identity.presume === false || identity.presume === "false") result.birthDateEstimated = "لا";
  const code = identity.codecomm;
  if (code !== undefined && code !== null && code !== "") {
    result.birthRegistryCommuneCode = validateCivilField("birthRegistryCommuneCode", code);
  }
  return result;
}

function cancelBody(response) {
  void response.body?.cancel().catch(() => {});
}

async function readRegistryJson(response) {
  if (Number(response.headers.get("content-length")) > maxResponseBytes || !response.body) {
    cancelBody(response);
    throw invalidResponse();
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > maxResponseBytes) throw invalidResponse();
    chunks.push(chunk);
  }
  try {
    const json = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes));
    return JSON.parse(json);
  } catch {
    throw invalidResponse();
  }
}

export function createCivilRegistryClient({ baseUrl, username, password, sectorId, fetchImpl = globalThis.fetch,
  timeoutMs = 5000 } = {}) {
  const config = checkedConfig({ baseUrl, username, password, sectorId });
  if (typeof fetchImpl !== "function" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new Error("Invalid civil registry configuration");
  }
  const loginUrl = new URL("api/Auth/login", config.baseUrl).href;
  const lookupUrl = new URL("api/MICLAT/GetIdentiteSecond", config.baseUrl).href;
  let cachedToken;
  let pendingLogin;

  async function send(url, payload, bearer, signal) {
    const headers = { Accept: "application/json", "Content-Type": "application/json", "Cache-Control": "no-store" };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const response = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(payload), redirect: "error", signal });
    if (signal.aborted || response.redirected || !response.ok) {
      cancelBody(response);
      if (!signal.aborted && !response.redirected && bearer && response.status === 401) return unauthorized;
      throw unavailable();
    }
    return readRegistryJson(response);
  }

  async function postJson(url, payload, bearer) {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(unavailable()), timeoutMs);
    });
    try {
      return await Promise.race([send(url, payload, bearer, controller.signal), deadline]);
    } catch (error) {
      controller.abort();
      throw error instanceof CivilRegistryError ? error : unavailable();
    } finally {
      clearTimeout(timer);
    }
  }

  async function authenticate() {
    const expiresAt = Date.now() + tokenLifetimeMs;
    const login = await postJson(loginUrl, { user: config.username, password: config.password });
    if (login?.success === false) throw unavailable();
    const token = login?.token;
    if (login?.success !== true || typeof token !== "string" || token.length > 8192 || !/^[A-Za-z0-9._~+/-]+=*$/u.test(token)) {
      throw invalidResponse();
    }
    cachedToken = { token, expiresAt };
    return cachedToken;
  }

  function getToken() {
    if (cachedToken?.expiresAt > Date.now()) return cachedToken;
    pendingLogin ??= authenticate().finally(() => { pendingLogin = undefined; });
    return pendingLogin;
  }

  async function lookup(nin) {
    if (!isValidNin(nin)) throw new TypeError("Invalid civil registry lookup request");
    const payload = { id_commune: null, nom: null, prenom: null, date: null, acteN: null, nin, id_sec: config.sectorId };
    for (let attempt = 0; attempt < 2; attempt++) {
      const auth = await getToken();
      const response = await postJson(lookupUrl, payload, auth.token);
      if (response !== unauthorized) return normalizeIdentity(response, nin);
      // Another lookup may have refreshed the token while this request was in flight.
      if (cachedToken === auth) cachedToken = undefined;
    }
    throw unavailable();
  }

  return { lookup };
}
