import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";
import { getPersonnelDossier } from "./personnel.mjs";

export async function careerOptions(db) {
  const [directions] = await db.query("SELECT direction_id AS id, name, direction_type AS type FROM directions ORDER BY name, direction_id");
  const [positions] = await db.query("SELECT position_id AS id, title FROM positions ORDER BY title, position_id");
  const [grades] = await db.query("SELECT grade_id AS id, grade_name AS name, grade_level AS level FROM grades ORDER BY grade_level, grade_name, grade_id");
  return { directions, positions, grades };
}

async function referenceExists(db, table, key, id) {
  if (id === null) return true;
  const [rows] = await db.execute(`SELECT ${key} FROM ${table} WHERE ${key} = ?`, [id]);
  return rows.length === 1;
}

export async function recordCareerDecision(pool, { employeeId, decision, userId, ip, authorize }) {
  return inTransaction(pool, async db => {
    if (authorize && !await authorize(db)) return { status: 403, error: "Forbidden" };
    const [employees] = await db.execute(`SELECT employee_id, recruitment_date, direction_id, position_id, grade_id
      FROM employees WHERE employee_id = ? FOR UPDATE`, [employeeId]);
    const previous = employees[0];
    if (!previous) return { status: 404, error: "Employee not found" };
    const recruited = previous.recruitment_date instanceof Date ? previous.recruitment_date.toISOString().slice(0, 10) :
      previous.recruitment_date ? String(previous.recruitment_date).slice(0, 10) : null;
    if (recruited && decision.effectiveDate < recruited) {
      return { status: 400, error: "Decision predates recruitment" };
    }
    const [versionRows] = await db.execute(`SELECT COALESCE(MAX(career_event_id), 0) AS version,
      MAX(effective_date) AS latest_date FROM career_events WHERE employee_id = ?`, [employeeId]);
    const version = versionRows[0];
    if (Number(version.version) !== decision.expectedVersion) return { status: 409, error: "Career dossier changed" };
    const latestDate = version.latest_date instanceof Date ? version.latest_date.toISOString().slice(0, 10) :
      version.latest_date ? String(version.latest_date).slice(0, 10) : null;
    if (latestDate && decision.effectiveDate < latestDate) return { status: 409, error: "Decision predates latest event" };
    const [duplicate] = await db.execute(`SELECT career_event_id FROM career_events
      WHERE employee_id = ? AND decision_number = ? LIMIT 1`, [employeeId, decision.decisionNumber]);
    if (duplicate.length) return { status: 409, error: "Decision reference already recorded" };

    const next = { directionId: decision.directionId, positionId: decision.positionId, gradeId: decision.gradeId };
    const old = { directionId: previous.direction_id, positionId: previous.position_id, gradeId: previous.grade_id };
    if (Object.keys(old).some(key => old[key] !== null && next[key] === null)) {
      return { status: 400, error: "A career decision cannot clear an existing reference" };
    }
    const changed = {
      direction: old.directionId !== next.directionId,
      position: old.positionId !== next.positionId,
      grade: old.gradeId !== next.gradeId
    };
    const requiredChange = {
      APPOINTMENT: "position", PROMOTION: "grade", GRADE_CHANGE: "grade",
      POSITION_CHANGE: "position", TRANSFER: "direction"
    }[decision.type];
    if (!changed[requiredChange]) return { status: 400, error: "Decision does not change the required field" };
    if (!(await referenceExists(db, "directions", "direction_id", next.directionId)) ||
        !(await referenceExists(db, "positions", "position_id", next.positionId)) ||
        !(await referenceExists(db, "grades", "grade_id", next.gradeId))) {
      return { status: 400, error: "Unknown career reference" };
    }

    const [created] = await db.execute(`INSERT INTO career_events
      (employee_id, event_type, previous_direction_id, new_direction_id,
       previous_position_id, new_position_id, previous_grade_id, new_grade_id,
       effective_date, decision_number, decision_date, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [employeeId, decision.type,
      old.directionId, next.directionId, old.positionId, next.positionId, old.gradeId, next.gradeId,
      decision.effectiveDate, decision.decisionNumber, decision.decisionDate, decision.description || null]);
    await db.execute(`UPDATE employees SET direction_id = ?, position_id = ?, grade_id = ?
      WHERE employee_id = ?`, [next.directionId, next.positionId, next.gradeId, employeeId]);
    await appendAudit(db, { userId, action: "CREATE", entityType: "CAREER_EVENT", entityId: created.insertId, ip,
      description: "RH career decision recorded", newValues: { employeeId, type: decision.type,
        effectiveDate: decision.effectiveDate, decisionNumber: decision.decisionNumber,
        decisionDate: decision.decisionDate, ...next } });
    await appendAudit(db, { userId, action: "UPDATE", entityType: "EMPLOYEE_CAREER", entityId: employeeId, ip,
      description: "Employee career state changed by decision", oldValues: old,
      newValues: { ...next, careerEventId: created.insertId } });
    return { status: 201, employee: await getPersonnelDossier(db, employeeId) };
  });
}
