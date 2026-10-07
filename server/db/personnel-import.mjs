import { createHash } from "node:crypto";
import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";

const DIRECTION_HEADERS = ["code", "name", "direction_type", "parent_code", "description"];
const EMPLOYEE_HEADERS = ["employee_number", "first_name", "last_name", "date_of_birth", "place_of_birth",
  "email", "phone", "recruitment_date", "direction_code", "employment_status"];
const DIRECTION_TYPES = new Set(["DIRECTION_GENERALE", "DIRECTION_NORMALE", "SOUS_DIRECTION"]);
const EMPLOYMENT_STATUSES = new Set(["ACTIVE", "SUSPENDED", "ON_LEAVE", "RETIRED", "TERMINATED"]);
const sourceCodePattern = /^[A-Za-z0-9._-]{1,64}$/u;
const sourceHash = value => createHash("sha256").update(value, "utf8").digest("hex");
const asDate = value => value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : "";

function csvRows(source, headers, label, optionalHeaders = []) {
  if (typeof source !== "string" || Buffer.byteLength(source, "utf8") > 25 * 1024 * 1024) {
    throw new Error(`${label}: CSV must be UTF-8 and at most 25 MB`);
  }
  const input = source.replace(/^\uFEFF/u, "");
  const rows = [];
  let row = [], field = "", state = "start";
  function finishField() { row.push(field); field = ""; state = "start"; }
  function finishRow() {
    finishField();
    if (row.length === 1 && row[0] === "") throw new Error(`${label}: blank row ${rows.length + 1}`);
    rows.push(row); row = [];
    if (rows.length > 100001) throw new Error(`${label}: too many rows`);
  }
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === "\0") throw new Error(`${label}: NUL byte in CSV`);
    if (state === "quoted") {
      if (char === '"' && input[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') state = "afterQuote";
      else field += char;
      continue;
    }
    if (char === '"') {
      if (state !== "start") throw new Error(`${label}: invalid quote in row ${rows.length + 1}`);
      state = "quoted"; continue;
    }
    if (char === ",") { finishField(); continue; }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      finishRow(); continue;
    }
    if (state === "afterQuote") throw new Error(`${label}: text after closing quote in row ${rows.length + 1}`);
    field += char; state = "plain";
  }
  if (state === "quoted") throw new Error(`${label}: unterminated quote`);
  if (row.length || field || state === "afterQuote") finishRow();
  const extendedHeaders = [...headers, ...optionalHeaders];
  const actualHeaders = optionalHeaders.length && rows[0]?.length === extendedHeaders.length ? extendedHeaders : headers;
  if (!rows.length || rows[0].length !== actualHeaders.length || rows[0].some((fieldName, index) => fieldName !== actualHeaders[index])) {
    throw new Error(`${label}: unexpected CSV header`);
  }
  return rows.slice(1).map((fields, index) => {
    if (fields.length !== actualHeaders.length) throw new Error(`${label}: wrong number of columns in row ${index + 2}`);
    return Object.fromEntries(actualHeaders.map((key, column) => [key, fields[column]]));
  });
}

function textField(value, label, maximum, required = false) {
  if (typeof value !== "string") throw new Error(`Invalid ${label}`);
  const text = value.normalize("NFC").trim();
  if ((required && !text) || text.length > maximum || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) {
    throw new Error(`Invalid ${label}`);
  }
  return text;
}

function dateField(value, label, required = false) {
  const text = value.trim();
  if (!text && !required) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text)) throw new Error(`Invalid ${label}`);
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 2100 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day) throw new Error(`Invalid ${label}`);
  return text;
}

function codeField(value, label, required = false) {
  const code = value.trim().toUpperCase();
  if ((!code && required) || (code && !sourceCodePattern.test(code))) throw new Error(`Invalid ${label}`);
  return code;
}

export function parsePersonnelSources(directionsCsv, employeesCsv) {
  const directionRows = csvRows(directionsCsv, DIRECTION_HEADERS, "directions");
  const employeeRows = csvRows(employeesCsv, EMPLOYEE_HEADERS, "employees", ["internal_code"]);
  const directions = directionRows.map((row, index) => {
    const direction = {
      code: codeField(row.code, "direction code", true), name: textField(row.name, "direction name", 150, true),
      type: row.direction_type.trim(), parentCode: codeField(row.parent_code, "parent code"),
      description: textField(row.description, "direction description", 255), row: index + 2
    };
    if (!DIRECTION_TYPES.has(direction.type)) throw new Error(`Invalid direction_type in row ${direction.row}`);
    return direction;
  });
  const directionByCode = new Map();
  for (const direction of directions) {
    if (directionByCode.has(direction.code)) throw new Error(`Duplicate direction code in row ${direction.row}`);
    directionByCode.set(direction.code, direction);
  }
  const sorted = [], visited = new Set(), visiting = new Set();
  function visit(direction) {
    if (visited.has(direction.code)) return;
    if (visiting.has(direction.code)) throw new Error(`Direction hierarchy cycle in row ${direction.row}`);
    visiting.add(direction.code);
    const parent = direction.parentCode ? directionByCode.get(direction.parentCode) : null;
    if (direction.parentCode && !parent) throw new Error(`Unknown parent direction in row ${direction.row}`);
    if (parent) visit(parent);
    const valid = direction.type === "DIRECTION_GENERALE" ? !parent :
      direction.type === "DIRECTION_NORMALE" ? !parent || parent.type === "DIRECTION_GENERALE" :
        !!parent && ["DIRECTION_NORMALE", "SOUS_DIRECTION"].includes(parent.type);
    if (!valid) throw new Error(`Invalid direction hierarchy in row ${direction.row}`);
    visiting.delete(direction.code); visited.add(direction.code); sorted.push(direction);
  }
  directions.forEach(visit);

  const employees = employeeRows.map((row, index) => {
    const employeeNumber = textField(row.employee_number, "employee_number", 50, true);
    const internalCode = textField(row.internal_code ?? "", "internal_code", 64);
    if (internalCode && !sourceCodePattern.test(internalCode)) throw new Error(`Invalid internal_code in row ${index + 2}`);
    const email = textField(row.email, "email", 150).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw new Error(`Invalid email in row ${index + 2}`);
    const directionCode = codeField(row.direction_code, "direction_code");
    if (directionCode && !directionByCode.has(directionCode)) throw new Error(`Unknown direction_code in row ${index + 2}`);
    const status = row.employment_status.trim() || "ACTIVE";
    if (!EMPLOYMENT_STATUSES.has(status)) throw new Error(`Invalid employment_status in row ${index + 2}`);
    return {
      employeeNumber, internalCode, internalCodeProvided: Object.hasOwn(row, "internal_code"),
      firstName: textField(row.first_name, "first_name", 100, true),
      lastName: textField(row.last_name, "last_name", 100, true),
      dateOfBirth: dateField(row.date_of_birth, "date_of_birth", true),
      placeOfBirth: textField(row.place_of_birth, "place_of_birth", 150), email,
      phone: textField(row.phone, "phone", 50),
      recruitmentDate: dateField(row.recruitment_date, "recruitment_date"),
      directionCode, status, row: index + 2
    };
  });
  const numbers = new Set(), emails = new Set(), internalCodes = new Set();
  for (const employee of employees) {
    const numberKey = employee.employeeNumber.toLocaleUpperCase("fr");
    if (numbers.has(numberKey)) throw new Error(`Duplicate employee number in row ${employee.row}`);
    numbers.add(numberKey);
    if (employee.internalCode && internalCodes.has(employee.internalCode)) throw new Error(`Duplicate internal code in row ${employee.row}`);
    if (employee.internalCode) internalCodes.add(employee.internalCode);
    if (employee.email && emails.has(employee.email)) throw new Error(`Duplicate employee email in row ${employee.row}`);
    if (employee.email) emails.add(employee.email);
  }
  return { directions: sorted, employees };
}

export async function importPersonnel(pool, { directionsCsv, employeesCsv, sourceLabel, apply = false }) {
  const label = textField(sourceLabel, "source label", 150, true);
  const parsed = parsePersonnelSources(directionsCsv, employeesCsv);
  return inTransaction(pool, async db => {
    const [existingDirections] = await db.query(`SELECT d.direction_id, d.source_code, d.name, d.direction_type,
      d.description, p.source_code AS parent_code FROM directions d
      LEFT JOIN directions p ON p.direction_id = d.parent_direction_id`);
    const byCode = new Map(existingDirections.filter(row => row.source_code).map(row => [row.source_code, row]));
    const directionIds = new Map();
    let newDirections = 0;
    for (const direction of parsed.directions) {
      const prior = byCode.get(direction.code);
      if (prior) {
        if (prior.name !== direction.name || prior.direction_type !== direction.type ||
            (prior.parent_code || "") !== direction.parentCode || (prior.description || "") !== direction.description) {
          throw new Error(`Existing direction conflicts with input row ${direction.row}`);
        }
        directionIds.set(direction.code, prior.direction_id);
      } else {
        if (existingDirections.some(row => row.name === direction.name && row.direction_type === direction.type)) {
          throw new Error(`Direction name already exists without matching source code in row ${direction.row}`);
        }
        newDirections += 1;
        if (apply) {
          const [created] = await db.execute(`INSERT INTO directions
            (source_code, name, direction_type, parent_direction_id, parent_direction_type, description)
            VALUES (?, ?, ?, ?, ?, ?)`, [direction.code, direction.name, direction.type,
            direction.parentCode ? directionIds.get(direction.parentCode) : null,
            direction.parentCode ? parsed.directions.find(item => item.code === direction.parentCode).type : null,
            direction.description || null]);
          directionIds.set(direction.code, created.insertId);
        }
      }
    }
    const [existingEmployees] = await db.query(`SELECT e.*, d.source_code AS direction_code FROM employees e
      LEFT JOIN directions d ON d.direction_id = e.direction_id`);
    const employeeByNumber = new Map(existingEmployees.map(row => [row.employee_number.toLocaleUpperCase("fr"), row]));
    const codeOwners = new Map(existingEmployees.filter(row => row.internal_code).map(row =>
      [row.internal_code, row.employee_number.toLocaleUpperCase("fr")]));
    const emailOwners = new Map(existingEmployees.filter(row => row.email).map(row =>
      [row.email.toLowerCase(), row.employee_number.toLocaleUpperCase("fr")]));
    let newEmployees = 0;
    for (const employee of parsed.employees) {
      const key = employee.employeeNumber.toLocaleUpperCase("fr");
      if (employee.internalCode && codeOwners.has(employee.internalCode) && codeOwners.get(employee.internalCode) !== key) {
        throw new Error(`Internal code belongs to another record in row ${employee.row}`);
      }
      if (employee.email && emailOwners.has(employee.email) && emailOwners.get(employee.email) !== key) {
        throw new Error(`Employee email belongs to another record in row ${employee.row}`);
      }
      const prior = employeeByNumber.get(key);
      if (prior) {
        if (prior.first_name !== employee.firstName || prior.last_name !== employee.lastName ||
            (employee.internalCodeProvided && (prior.internal_code || "") !== employee.internalCode) ||
            asDate(prior.date_of_birth) !== employee.dateOfBirth || (prior.place_of_birth || "") !== employee.placeOfBirth ||
            (prior.email || "").toLowerCase() !== employee.email || (prior.phone || "") !== employee.phone ||
            asDate(prior.recruitment_date) !== employee.recruitmentDate ||
            (prior.direction_code || "") !== employee.directionCode || prior.employment_status !== employee.status) {
          throw new Error(`Existing employee conflicts with input row ${employee.row}`);
        }
      } else {
        newEmployees += 1;
      }
    }
    const summary = { directions: { inserted: newDirections, unchanged: parsed.directions.length - newDirections },
      employees: { inserted: newEmployees, unchanged: parsed.employees.length - newEmployees }, apply };
    if (!apply) return summary;
    const directionHash = sourceHash(directionsCsv), employeeHash = sourceHash(employeesCsv);
    const [principalRows] = await db.query("SELECT CURRENT_USER() AS principal");
    const [batch] = await db.execute(`INSERT INTO personnel_import_batches
      (source_label, database_principal, directions_sha256, employees_sha256, inserted_directions, inserted_employees,
       unchanged_directions, unchanged_employees) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [label, principalRows[0].principal, directionHash, employeeHash, newDirections, newEmployees,
      summary.directions.unchanged, summary.employees.unchanged]);
    for (const direction of parsed.directions) {
      if (byCode.has(direction.code)) continue;
      await appendAudit(db, { action: "CREATE", entityType: "DIRECTION", entityId: directionIds.get(direction.code),
        description: "Direction imported from supplied source", newValues: { batchId: batch.insertId, sourceCode: direction.code } });
    }
    for (const employee of parsed.employees) {
      if (employeeByNumber.has(employee.employeeNumber.toLocaleUpperCase("fr"))) continue;
      const [created] = await db.execute(`INSERT INTO employees
        (employee_number, first_name, last_name, date_of_birth, place_of_birth, email, phone,
         recruitment_date, direction_id, employment_status, internal_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [employee.employeeNumber, employee.firstName, employee.lastName, employee.dateOfBirth,
        employee.placeOfBirth || null, employee.email || null, employee.phone || null,
        employee.recruitmentDate || null, employee.directionCode ? directionIds.get(employee.directionCode) : null,
        employee.status, employee.internalCode || null]);
      await appendAudit(db, { action: "CREATE", entityType: "EMPLOYEE", entityId: created.insertId,
        description: "Employee imported from supplied source", newValues: { batchId: batch.insertId } });
    }
    await appendAudit(db, { action: "CREATE", entityType: "PERSONNEL_IMPORT", entityId: batch.insertId,
      description: "Personnel source imported", newValues: { sourceLabel: label,
        databasePrincipal: principalRows[0].principal, directionsSha256: directionHash,
        employeesSha256: employeeHash, summary } });
    return { ...summary, batchId: batch.insertId };
  });
}
