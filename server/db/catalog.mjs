import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { insertDocumentTemplate } from "./document-templates.mjs";
import { templateInputErrors } from "../../src/shared/admin-management.js";
import { leaveDurationPolicy, leaveNameErrors, validLeaveReason } from "../../src/shared/leave-rules.js";

const CATALOG_ENTRY_LIMIT = 1000;

function jsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

const documentFrom = row => ({ id: row.type_id, kind: row.kind,
  names: { fr: row.name_fr, en: row.name_en, ar: row.name_ar }, active: !!row.active,
  templateKey: row.template_key || null, templateReviewRequired: !!row.template_review_required,
  requestFields: jsonArray(row.request_fields), templateRevisionId: row.active_template_revision_id ? Number(row.active_template_revision_id) : null });
export const leaveFrom = row => ({ id: row.type_id,
  names: { fr: row.name, en: row.name_en, ar: row.name_ar },
  defaultDays: row.default_days === null ? null : Number(row.default_days), active: !!row.active,
  requiresBalance: !!row.requires_balance, templateKey: row.template_key || null,
  templateReviewRequired: !!row.template_review_required, requestFields: jsonArray(row.request_fields),
  balanceGroup: row.balance_type_key || null,
  ...leaveRuleDto(row) });

function leaveRuleDto(row) {
  const policy = leaveDurationPolicy(row);
  const unavailableReason = !row.active ? "LEAVE_TYPE_UNAVAILABLE" : policy.templateKey === "exceptional-leave" ?
    "LEAVE_TEMPLATE_UNAVAILABLE" : !policy.configured ? "LEAVE_TYPE_UNCONFIGURED" : null;
  return { maxDays: policy.maxDays, fixedDays: policy.fixedDays, rulesVersion: Number(row.rules_version || 1),
    requestable: unavailableReason === null, unavailableReason };
}

export async function listDocumentTypes(db) {
  const [rows] = await db.query(`SELECT * FROM document_catalog_types
    ORDER BY created_at DESC, type_id DESC`);
  return rows.map(documentFrom);
}

export async function createDocumentType(pool, { id, kind, names, template, actorId, ip, authorize }) {
  if (template && templateInputErrors(template).length) return { status: 400 };
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403 };
    const [sameName] = await db.execute("SELECT * FROM document_catalog_types WHERE LOWER(name_fr) = LOWER(?) LIMIT 1 FOR UPDATE", [names.fr]);
    if (sameName.length) return { status: 409, existingType: documentFrom(sameName[0]) };
    const [count] = await db.query("SELECT COUNT(*) AS total FROM document_catalog_types");
    if (count[0].total >= CATALOG_ENTRY_LIMIT) return { status: 503 };
    await db.execute(`INSERT INTO document_catalog_types
      (type_id, kind, name_fr, name_en, name_ar, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?)`, [id, kind, names.fr, names.en, names.ar, actorId]);
    const revision = template ? await insertDocumentTemplate(db, { id, template, expectedVersion: 0,
      reason: "Initial document template", userId: actorId, ip }) : null;
    if (revision && revision.status !== 200) throw new Error("Document template creation failed");
    await appendAudit(db, { userId: actorId, action: "CREATE", entityType: "DOCUMENT_TYPE",
      ip, description: `Document type ${id} created` });
    return { status: 201, type: { id, kind, names, active: true,
      templateKey: null, templateReviewRequired: false, requestFields: [], templateRevisionId: revision?.template.id ?? null } };
  });
}

export async function retireDocumentType(pool, { id, actorId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403 };
    const [rows] = await db.execute("SELECT * FROM document_catalog_types WHERE type_id = ? FOR UPDATE", [id]);
    if (!rows.length) return { status: 404 };
    if (!rows[0].active) return { status: 409 };
    await db.execute(`UPDATE document_catalog_types SET active = FALSE,
      retired_by_user_id = ?, retired_at = UTC_TIMESTAMP(3) WHERE type_id = ?`, [actorId, id]);
    await appendAudit(db, { userId: actorId, action: "DELETE", entityType: "DOCUMENT_TYPE",
      ip, description: `Document type ${id} retired` });
    return { status: 200, type: { ...documentFrom(rows[0]), active: false } };
  });
}

export async function listLeaveTypes(db) {
  const [rows] = await db.query(`SELECT c.*, l.name, l.default_days, bc.type_id AS balance_type_key
    FROM leave_type_catalog c JOIN leave_types l ON l.leave_type_id = c.leave_type_id
    LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = c.balance_type_id
    ORDER BY c.created_at, c.type_id`);
  return rows.map(leaveFrom);
}

export async function createLeaveType(pool, { id, names, defaultDays, requiresBalance = true, actorId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403 };
    const [sameName] = await db.execute("SELECT leave_type_id FROM leave_types WHERE LOWER(name) = LOWER(?) LIMIT 1 FOR UPDATE", [names.fr]);
    if (sameName.length) return { status: 409 };
    const [count] = await db.query("SELECT COUNT(*) AS total FROM leave_type_catalog");
    if (count[0].total >= CATALOG_ENTRY_LIMIT) return { status: 503 };
    const [created] = await db.execute("INSERT INTO leave_types (name, default_days) VALUES (?, ?)", [names.fr, defaultDays]);
    await db.execute(`INSERT INTO leave_type_catalog
      (type_id, leave_type_id, name_en, name_ar, requires_balance, balance_type_id, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, created.insertId, names.en, names.ar, requiresBalance, requiresBalance ? created.insertId : null, actorId]);
    await appendAudit(db, { userId: actorId, action: "CREATE", entityType: "LEAVE_TYPE",
      entityId: created.insertId, ip, description: `Leave type ${id} created` });
    return { status: 201, type: { id, names, defaultDays, active: true, requiresBalance,
      templateKey: null, templateReviewRequired: false, requestFields: [],
      balanceGroup: requiresBalance ? id : null, ...leaveRuleDto({ active: true, default_days: defaultDays }) } };
  });
}

export async function updateLeaveType(pool, { id, names, maxDays, requiresBalance, expectedVersion, reason, actorId, ip, authorize }) {
  const fields = [];
  fields.push(...leaveNameErrors(names));
  if (!Number.isInteger(maxDays) || maxDays < 1 || maxDays > 3650) fields.push("maxDays");
  if (typeof requiresBalance !== "boolean") fields.push("requiresBalance");
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) fields.push("expectedVersion");
  if (!validLeaveReason(reason, 5, 500)) fields.push("reason");
  if (fields.length) return { status: 400, code: "LEAVE_INVALID_FIELDS", fields, error: "Verify leave type fields" };
  return inTransaction(pool, async db => {
    if (!authorize || !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [rows] = await db.execute(`SELECT c.*, l.name, l.default_days, bc.type_id AS balance_type_key
      FROM leave_type_catalog c JOIN leave_types l ON l.leave_type_id = c.leave_type_id
      LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = c.balance_type_id
      WHERE c.type_id = ? FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row || !row.active) return { status: 404, code: "LEAVE_TYPE_UNAVAILABLE", error: "Leave type unavailable" };
    if (Number(row.rules_version) !== expectedVersion)
      return { status: 409, code: "LEAVE_VERSION_CONFLICT", error: "Leave type changed; review the current version" };
    const fixedDays = leaveDurationPolicy(row).fixedDays;
    if (fixedDays !== null && maxDays !== fixedDays)
      return { status: 400, code: "LEAVE_FIXED_DURATION", fields: ["maxDays"], error: "Fixed template duration cannot be changed" };
    const [duplicates] = await db.execute(`SELECT leave_type_id FROM leave_types
      WHERE LOWER(name) = LOWER(?) AND leave_type_id <> ? LIMIT 1 FOR UPDATE`, [names.fr, row.leave_type_id]);
    if (duplicates.length) return { status: 409, code: "LEAVE_DUPLICATE_NAME", fields: ["names.fr"], error: "Leave type already exists" };
    await db.execute("UPDATE leave_types SET name = ?, default_days = ? WHERE leave_type_id = ?", [names.fr, maxDays, row.leave_type_id]);
    const balanceTypeId = row.balance_type_id ?? (requiresBalance ? row.leave_type_id : null);
    await db.execute(`UPDATE leave_type_catalog SET name_en = ?, name_ar = ?, requires_balance = ?,
      balance_type_id = ?, rules_version = rules_version + 1 WHERE type_id = ?`,
    [names.en, names.ar, requiresBalance, balanceTypeId, id]);
    const type = leaveFrom({ ...row, name: names.fr, name_en: names.en, name_ar: names.ar, default_days: maxDays,
      requires_balance: requiresBalance, balance_type_id: balanceTypeId,
      balance_type_key: row.balance_type_key || (balanceTypeId ? id : null), rules_version: expectedVersion + 1 });
    await appendAudit(db, { userId: actorId, action: "UPDATE", entityType: "LEAVE_TYPE", entityId: row.leave_type_id, ip,
      description: "Leave type modified by administrator", oldValues: leaveFrom(row), newValues: { ...type, reason } });
    return { status: 200, type };
  });
}

export async function retireLeaveType(pool, { id, actorId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403 };
    const [rows] = await db.execute(`SELECT c.*, l.name, l.default_days, bc.type_id AS balance_type_key
      FROM leave_type_catalog c JOIN leave_types l ON l.leave_type_id = c.leave_type_id
      LEFT JOIN leave_type_catalog bc ON bc.leave_type_id = c.balance_type_id
      WHERE c.type_id = ? FOR UPDATE`, [id]);
    if (!rows.length) return { status: 404 };
    if (!rows[0].active) return { status: 409 };
    await db.execute(`UPDATE leave_type_catalog SET active = FALSE,
      retired_by_user_id = ?, retired_at = UTC_TIMESTAMP(3) WHERE type_id = ?`, [actorId, id]);
    await appendAudit(db, { userId: actorId, action: "DELETE", entityType: "LEAVE_TYPE",
      entityId: rows[0].leave_type_id, ip, description: `Leave type ${id} retired` });
    return { status: 200, type: { ...leaveFrom(rows[0]), active: false } };
  });
}
