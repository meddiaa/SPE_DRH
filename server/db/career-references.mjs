import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { validateCareerReferenceData, careerReferenceFingerprint, CAREER_REFERENCE_KEYS } from "../lib/career-reference-validation.mjs";
import { algeriaToday, isValidCareerDate } from "../../src/shared/career-dates.js";
import { gradeIndexTable, seniorityHeaders, seniorityIndexTable, seniorPositionAllowanceTable,
  rankCategoryTable, seniorFunctionCategoryTable } from "../../src/features/hr/career-workbook-data.js";

const sources = new Set(["supplied-workbook", "hr-correction", "official-document"]);
const sourceData = () => ({ gradeIndexTable, seniorityHeaders, seniorityIndexTable, seniorPositionAllowanceTable,
  rankCategoryTable, seniorFunctionCategoryTable });
const plainDate = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const dateForAlgiers = () => algeriaToday();
const numberOrNull = value => value === null || value === undefined ? null : Number(value);

async function snapshotById(db, snapshotId, lock = false) {
  const [rows] = await db.execute(`SELECT id, version, source, status, effective_from, fingerprint, actor_user_id, created_at
    FROM career_reference_snapshots WHERE id = ?${lock ? " FOR UPDATE" : ""}`, [snapshotId]);
  const row = rows[0];
  if (!row) return null;
  const id = Number(row.id);
  const [gradeRows] = await db.execute(`SELECT c.group_name, c.category_label, c.numeric_category, g.minimum_index,
    g.step_0, g.step_1, g.step_2, g.step_3, g.step_4, g.step_5, g.step_6, g.step_7, g.step_8,
    g.step_9, g.step_10, g.step_11, g.step_12 FROM career_reference_grade_index_rows g
    JOIN career_reference_grade_categories c ON c.snapshot_id = g.snapshot_id AND c.category_key = g.category_key
    WHERE g.snapshot_id = ? ORDER BY g.row_index`, [id]);
  const [headers] = await db.execute("SELECT label FROM career_reference_seniority_headers WHERE snapshot_id = ? ORDER BY position", [id]);
  const [seniorityRows] = await db.execute(`SELECT category, value_0, value_1, value_2, value_3, value_4, value_5, value_6,
    value_7, value_8, value_9, value_10, value_11, value_12 FROM career_reference_seniority_index_rows
    WHERE snapshot_id = ? ORDER BY row_index`, [id]);
  const [allowanceRows] = await db.execute("SELECT level, allowance FROM career_reference_senior_position_allowances WHERE snapshot_id = ? ORDER BY level", [id]);
  const [rankRows] = await db.execute("SELECT rank_name, category FROM career_reference_rank_categories WHERE snapshot_id = ? ORDER BY row_index", [id]);
  const [functionRows] = await db.execute("SELECT function_name, category FROM career_reference_senior_function_categories WHERE snapshot_id = ? ORDER BY row_index", [id]);
  const data = {
    gradeIndexTable: gradeRows.map(item => ({ group: item.group_name,
      category: item.numeric_category === null ? item.category_label : Number(item.numeric_category),
      minimumIndex: Number(item.minimum_index), steps: Array.from({ length: 13 }, (_, i) => Number(item[`step_${i}`])) })),
    seniorityHeaders: headers.map(item => item.label),
    seniorityIndexTable: seniorityRows.map(item => ({ category: item.category,
      values: Array.from({ length: 13 }, (_, i) => Number(item[`value_${i}`])) })),
    seniorPositionAllowanceTable: allowanceRows.map(item => ({ level: Number(item.level), allowance: Number(item.allowance) })),
    rankCategoryTable: rankRows.map(item => ({ rank: item.rank_name, category: Number(item.category) })),
    seniorFunctionCategoryTable: functionRows.map(item => ({ function: item.function_name, category: item.category }))
  };
  const validation = validateCareerReferenceData(data);
  if (validation.fields.length || careerReferenceFingerprint(validation.data) !== row.fingerprint) {
    throw new Error("Career reference snapshot integrity check failed");
  }
  return { id, version: Number(row.version), source: row.source, status: row.status,
    effectiveFrom: plainDate(row.effective_from), fingerprint: row.fingerprint,
    publishedBy: numberOrNull(row.actor_user_id), createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    data };
}

export async function getCareerReferenceSnapshot(db, snapshotId) {
  if (!Number.isSafeInteger(Number(snapshotId)) || Number(snapshotId) < 1) return null;
  return snapshotById(db, Number(snapshotId));
}

export async function getActiveCareerReferences(db) {
  const [rows] = await db.execute(`SELECT snapshot_id FROM active_career_reference_snapshot WHERE singleton_id = 1`);
  if (!rows.length) return null;
  return snapshotById(db, Number(rows[0].snapshot_id));
}

export async function getCareerReferenceVersions(pool) {
  const [rows] = await pool.execute(`SELECT s.id, s.version, s.source, s.status, s.effective_from, s.fingerprint,
    s.actor_user_id, s.created_at, (a.snapshot_id = s.id) AS active FROM career_reference_snapshots s
    LEFT JOIN active_career_reference_snapshot a ON a.singleton_id = 1 ORDER BY s.version DESC LIMIT 100`);
  return rows.map(row => ({ id: Number(row.id), version: Number(row.version), source: row.source, status: row.status,
    effectiveFrom: plainDate(row.effective_from), fingerprint: row.fingerprint,
    publishedBy: numberOrNull(row.actor_user_id), active: Boolean(row.active),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at }));
}

function validPublication(input) {
  return input && Number.isSafeInteger(input.expectedVersion) && input.expectedVersion >= 0 &&
    Number.isSafeInteger(input.actorUserId) && input.actorUserId > 0 && sources.has(input.source) &&
    typeof input.reason === "string" && input.reason.length >= 5 && input.reason.length <= 500 &&
    input.reason === input.reason.trim() && !/[\u0000-\u001f\u007f]/u.test(input.reason) &&
    isValidCareerDate(input.effectiveFrom);
}

async function insertSnapshotData(db, snapshotId, data) {
  for (let i = 0; i < data.gradeIndexTable.length; i++) {
    const row = data.gradeIndexTable[i];
    const categoryKey = String(row.category);
    await db.execute(`INSERT INTO career_reference_grade_categories
      (snapshot_id, category_key, numeric_category, group_name, category_label) VALUES (?, ?, ?, ?, ?)`,
    [snapshotId, categoryKey, Number.isInteger(row.category) ? row.category : null, row.group, categoryKey]);
    await db.execute(`INSERT INTO career_reference_grade_index_rows
      (snapshot_id, row_index, category_key, minimum_index, ${Array.from({ length: 13 }, (_, index) => `step_${index}`).join(", ")})
      VALUES (${Array.from({ length: 17 }, () => "?").join(", ")})`,
    [snapshotId, i + 1, categoryKey, row.minimumIndex, ...row.steps]);
  }
  for (let i = 0; i < data.seniorityHeaders.length; i++) {
    await db.execute("INSERT INTO career_reference_seniority_headers (snapshot_id, position, label) VALUES (?, ?, ?)",
      [snapshotId, i + 1, data.seniorityHeaders[i]]);
  }
  for (let i = 0; i < data.seniorityIndexTable.length; i++) {
    const row = data.seniorityIndexTable[i];
    await db.execute(`INSERT INTO career_reference_seniority_index_rows
      (snapshot_id, row_index, category, ${Array.from({ length: 13 }, (_, index) => `value_${index}`).join(", ")})
      VALUES (${Array.from({ length: 16 }, () => "?").join(", ")})`, [snapshotId, i + 1, row.category, ...row.values]);
  }
  for (const row of data.seniorPositionAllowanceTable) {
    await db.execute("INSERT INTO career_reference_senior_position_allowances (snapshot_id, level, allowance) VALUES (?, ?, ?)",
      [snapshotId, row.level, row.allowance]);
  }
  for (let i = 0; i < data.rankCategoryTable.length; i++) {
    const row = data.rankCategoryTable[i];
    await db.execute("INSERT INTO career_reference_rank_categories (snapshot_id, row_index, rank_name, category) VALUES (?, ?, ?, ?)",
      [snapshotId, i + 1, row.rank, row.category]);
  }
  for (let i = 0; i < data.seniorFunctionCategoryTable.length; i++) {
    const row = data.seniorFunctionCategoryTable[i];
    await db.execute("INSERT INTO career_reference_senior_function_categories (snapshot_id, row_index, function_name, category) VALUES (?, ?, ?, ?)",
      [snapshotId, i + 1, row.function, row.category]);
  }
}

async function createSnapshot(db, { version, data, source, effectiveFrom, actorUserId }) {
  const fingerprint = careerReferenceFingerprint(data);
  const [created] = await db.execute(`INSERT INTO career_reference_snapshots
    (version, source, status, effective_from, fingerprint, actor_user_id, created_at)
    VALUES (?, ?, 'PROVISIONAL', ?, ?, ?, UTC_TIMESTAMP(3))`,
  [version, source, effectiveFrom, fingerprint, actorUserId]);
  const snapshotId = Number(created.insertId);
  await insertSnapshotData(db, snapshotId, data);
  await db.execute(`INSERT INTO active_career_reference_snapshot (singleton_id, snapshot_id) VALUES (1, ?)
    ON DUPLICATE KEY UPDATE snapshot_id = VALUES(snapshot_id)`, [snapshotId]);
  return snapshotId;
}

export async function publishCareerReferenceSnapshot(pool, input) {
  if (!validPublication(input)) return { status: 400, error: "Invalid career reference publication" };
  const validation = validateCareerReferenceData(input.data);
  if (validation.fields.length) return { status: 400, error: "Invalid career references", fields: validation.fields };
  try {
    return await inTransaction(pool, async db => {
      if (input.authorize && !await input.authorize(db)) return { status: 403, error: "Forbidden" };
      const current = await getActiveCareerReferencesForUpdate(db);
      const currentVersion = current?.version ?? 0;
      if (currentVersion !== input.expectedVersion) return { status: 409, error: "Career reference version conflict", version: currentVersion };
      if (input.data && current?.fingerprint === careerReferenceFingerprint(validation.data)) {
        return { status: 409, error: "Career references have not changed", version: currentVersion };
      }
      const [versionRows] = await db.execute("SELECT COALESCE(MAX(version), 0) AS version FROM career_reference_snapshots");
      const version = Number(versionRows[0].version) + 1;
      const id = await createSnapshot(db, { version, data: validation.data, source: input.source,
        effectiveFrom: input.effectiveFrom, actorUserId: input.actorUserId });
      await appendAudit(db, { userId: input.actorUserId, action: "CREATE", entityType: "CAREER_REFERENCE_SNAPSHOT",
        entityId: id, ip: input.ip || null, description: "Admin provisional career reference snapshot published",
        oldValues: current ? { id: current.id, version: current.version } : null,
        newValues: { id, version, source: input.source, status: "PROVISIONAL", effectiveFrom: input.effectiveFrom,
          fingerprint: careerReferenceFingerprint(validation.data), reason: input.reason } });
      return { status: 201, snapshot: await snapshotById(db, id) };
    });
  } catch (error) {
    if (["ER_DUP_ENTRY", "ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error?.code)) {
      return { status: 409, error: "Career reference version conflict" };
    }
    throw error;
  }
}

async function getActiveCareerReferencesForUpdate(db) {
  const [rows] = await db.execute("SELECT snapshot_id FROM active_career_reference_snapshot WHERE singleton_id = 1 FOR UPDATE");
  return rows.length ? snapshotById(db, Number(rows[0].snapshot_id), true) : null;
}

export async function ensureInitialCareerReferenceSnapshot(pool) {
  const validation = validateCareerReferenceData(sourceData());
  if (validation.fields.length) throw new Error(`Bundled career references are invalid: ${validation.fields.join(", ")}`);
  for (let attempt = 0; ; attempt++) {
    try {
      return await inTransaction(pool, async db => {
        const current = await getActiveCareerReferencesForUpdate(db);
        if (current) return current;
        const [rows] = await db.execute("SELECT COALESCE(MAX(version), 0) AS version FROM career_reference_snapshots");
        const version = Number(rows[0].version) + 1;
        const id = await createSnapshot(db, { version, data: validation.data, source: "supplied-workbook",
          effectiveFrom: dateForAlgiers(), actorUserId: null });
        const [records] = await db.execute(`UPDATE employee_career_records SET reference_version_id = ?, updated_at = updated_at
          WHERE section IN ('initial', 'current') AND reference_version_id IS NULL`, [id]);
        const [revisions] = await db.execute(`UPDATE employee_career_record_revisions revision
          JOIN employee_career_records record ON record.employee_id = revision.employee_id AND record.section = revision.section
          SET revision.reference_version_id = ?
          WHERE revision.section IN ('initial', 'current') AND revision.reference_version_id IS NULL`, [id]);
        await appendAudit(db, { action: "CREATE", entityType: "CAREER_REFERENCE_SNAPSHOT", entityId: id,
          description: "System seeded provisional career references and pinned legacy career records",
          newValues: { version, source: "supplied-workbook", status: "PROVISIONAL",
            backfilledRecords: records.affectedRows, backfilledRevisions: revisions.affectedRows } });
        return snapshotById(db, id);
      });
    } catch (error) {
      if (attempt < 1 && ["ER_LOCK_DEADLOCK", "ER_DUP_ENTRY"].includes(error?.code)) continue;
      throw error;
    }
  }
}

export { CAREER_REFERENCE_KEYS };
