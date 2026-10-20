const dateText = value => value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : null;

const employeeColumns = `e.employee_id, e.employee_number, e.internal_code, e.first_name, e.last_name, e.employment_status,
  d.direction_id, d.name AS direction_name, d.direction_type, d.parent_direction_id,
  p.position_id, p.title AS position_title, g.grade_id, g.grade_name, g.grade_level`;
const employeeJoins = `FROM employees e
  LEFT JOIN directions d ON d.direction_id = e.direction_id
  LEFT JOIN positions p ON p.position_id = e.position_id
  LEFT JOIN grades g ON g.grade_id = e.grade_id`;

function summary(row) {
  return {
    id: row.employee_id, employeeNumber: row.employee_number, internalCode: row.internal_code,
    firstName: row.first_name, lastName: row.last_name, employmentStatus: row.employment_status,
    direction: row.direction_id ? { id: row.direction_id, name: row.direction_name,
      type: row.direction_type, parentId: row.parent_direction_id } : null,
    position: row.position_id ? { id: row.position_id, title: row.position_title } : null,
    grade: row.grade_id ? { id: row.grade_id, name: row.grade_name, level: row.grade_level } : null
  };
}

export async function listPersonnel(db, { query = "", name = "", internalCode = "", status = "", page = 1, pageSize = 25 } = {}) {
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) ||
      pageSize < 1 || pageSize > 100 || !Number.isSafeInteger((page - 1) * pageSize)) {
    throw new Error("Invalid personnel page");
  }
  const clauses = [];
  const args = [];
  if (query) {
    clauses.push(`INSTR(LOWER(CONCAT_WS(' ', e.internal_code, e.employee_number,
      e.first_name, e.last_name, d.name)), LOWER(?)) > 0`);
    args.push(query);
  }
  if (name) {
    clauses.push(`INSTR(LOWER(CONCAT_WS(' ', e.first_name, e.last_name)), LOWER(?)) > 0`);
    args.push(name);
  }
  if (internalCode) {
    clauses.push(`INSTR(LOWER(COALESCE(e.internal_code, '')), LOWER(?)) > 0`);
    args.push(internalCode);
  }
  if (status) {
    clauses.push("e.employment_status = ?");
    args.push(status);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const [countRows] = await db.execute(`SELECT COUNT(*) AS total ${employeeJoins}${where}`, args);
  const [rows] = await db.execute(`SELECT ${employeeColumns} ${employeeJoins}${where}
    ORDER BY e.last_name, e.first_name, e.employee_id LIMIT ? OFFSET ?`, [...args, pageSize, (page - 1) * pageSize]);
  return { employees: rows.map(summary), page, pageSize, total: countRows[0].total };
}

export async function getPersonnelDossier(db, id) {
  const [rows] = await db.execute(`SELECT ${employeeColumns}, e.date_of_birth, e.place_of_birth,
    e.email, e.phone, e.recruitment_date ${employeeJoins} WHERE e.employee_id = ?`, [id]);
  const row = rows[0];
  if (!row) return null;
  const [events] = await db.execute(`SELECT ce.career_event_id, ce.event_type, ce.effective_date,
    ce.decision_number, ce.decision_date, ce.description, ce.created_at,
    up.display_name AS recorded_by,
    pd.name AS previous_direction, nd.name AS new_direction,
    pp.title AS previous_position, np.title AS new_position,
    pg.grade_name AS previous_grade, ng.grade_name AS new_grade
    FROM career_events ce
    LEFT JOIN directions pd ON pd.direction_id = ce.previous_direction_id
    LEFT JOIN directions nd ON nd.direction_id = ce.new_direction_id
    LEFT JOIN positions pp ON pp.position_id = ce.previous_position_id
    LEFT JOIN positions np ON np.position_id = ce.new_position_id
    LEFT JOIN grades pg ON pg.grade_id = ce.previous_grade_id
    LEFT JOIN grades ng ON ng.grade_id = ce.new_grade_id
    LEFT JOIN audit_logs al ON al.audit_id = (SELECT MIN(a.audit_id) FROM audit_logs a
      WHERE a.entity_type = 'CAREER_EVENT' AND a.entity_id = ce.career_event_id AND a.action_type = 'CREATE')
    LEFT JOIN user_profiles up ON up.user_id = al.user_id
    WHERE ce.employee_id = ? ORDER BY ce.effective_date, ce.career_event_id`, [id]);
  return {
    ...summary(row), dateOfBirth: dateText(row.date_of_birth), placeOfBirth: row.place_of_birth,
    email: row.email, phone: row.phone, recruitmentDate: dateText(row.recruitment_date),
    careerVersion: events.reduce((maximum, event) => Math.max(maximum, Number(event.career_event_id)), 0),
    careerEvents: events.map(event => ({ id: event.career_event_id, type: event.event_type,
      effectiveDate: dateText(event.effective_date), decisionNumber: event.decision_number,
      decisionDate: dateText(event.decision_date), description: event.description,
      recordedAt: event.created_at instanceof Date ? event.created_at.toISOString() : event.created_at,
      recordedBy: event.recorded_by,
      previousDirection: event.previous_direction, newDirection: event.new_direction,
      previousPosition: event.previous_position, newPosition: event.new_position,
      previousGrade: event.previous_grade, newGrade: event.new_grade }))
  };
}
