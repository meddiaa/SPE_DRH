const number = value => value === null || value === undefined ? 0 : Number(value);

export async function activeReservationRows(db, { employeeId, balanceTypeId, year, exceptRequestId = null }) {
  const except = exceptRequestId === null ? "" : " AND leave_request_id <> ?";
  const values = [employeeId, balanceTypeId, year, ...(exceptRequestId === null ? [] : [exceptRequestId])];
  const [rows] = await db.execute(`SELECT leave_request_id, days FROM leave_request_reservations
    WHERE employee_id = ? AND balance_type_id = ? AND year = ? AND status = 'ACTIVE'${except}
    ORDER BY leave_request_id FOR UPDATE`, values);
  return rows;
}

export async function balanceReservationState(db, { employeeId, balanceTypeId, year, exceptRequestId = null }) {
  const [balances] = await db.execute(`SELECT allocated_days, used_days FROM leave_balances
    WHERE employee_id = ? AND leave_type_id = ? AND year = ? FOR UPDATE`,
  [employeeId, balanceTypeId, year]);
  const reservations = await activeReservationRows(db, { employeeId, balanceTypeId, year, exceptRequestId });
  const reservedDays = reservations.reduce((sum, row) => sum + number(row.days), 0);
  const balance = balances[0];
  const allocatedDays = number(balance?.allocated_days);
  const usedDays = number(balance?.used_days);
  return { allocatedDays, usedDays, reservedDays, availableDays: allocatedDays - usedDays - reservedDays };
}

export async function reservationShortages(db, { employeeId, balanceTypeId, charges, exceptRequestId = null }) {
  const shortages = [];
  const states = new Map();
  for (const charge of [...charges].sort((left, right) => left.year - right.year)) {
    const state = await balanceReservationState(db, { employeeId, balanceTypeId, year: charge.year, exceptRequestId });
    states.set(charge.year, state);
    if (state.availableDays < charge.days) shortages.push({ year: charge.year,
      missingDays: charge.days - state.availableDays, availableDays: state.availableDays, requestedDays: charge.days });
  }
  return { shortages, states };
}

export async function insertActiveReservations(db, { leaveRequestId, employeeId, balanceTypeId, charges }) {
  for (const charge of [...charges].sort((left, right) => left.year - right.year)) {
    await db.execute(`INSERT INTO leave_request_reservations
      (leave_request_id, employee_id, balance_type_id, year, days, status)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE')`,
    [leaveRequestId, employeeId, balanceTypeId, charge.year, charge.days]);
  }
}

export async function lockRequestReservations(db, leaveRequestId) {
  const [rows] = await db.execute(`SELECT leave_request_id, employee_id, balance_type_id, year, days, status
    FROM leave_request_reservations WHERE leave_request_id = ?
    ORDER BY balance_type_id, year FOR UPDATE`, [leaveRequestId]);
  return rows;
}

export async function transitionActiveReservations(db, leaveRequestId, status, expectedRows) {
  if (!new Set(["CONSUMED", "RELEASED"]).has(status)) throw new Error("Invalid reservation transition");
  const [result] = await db.execute(`UPDATE leave_request_reservations SET status = ?
    WHERE leave_request_id = ? AND status = 'ACTIVE'`, [status, leaveRequestId]);
  if (Number(result.affectedRows) !== expectedRows) throw new Error("Leave reservation state changed unexpectedly");
}

export async function activeReservationTotals(db, employeeId) {
  const [rows] = await db.execute(`SELECT r.balance_type_id, c.type_id, r.year, SUM(r.days) AS reserved_days
    FROM leave_request_reservations r JOIN leave_type_catalog c ON c.leave_type_id = r.balance_type_id
    WHERE r.employee_id = ? AND r.status = 'ACTIVE'
    GROUP BY r.balance_type_id, c.type_id, r.year ORDER BY r.balance_type_id, r.year`, [employeeId]);
  return rows;
}
