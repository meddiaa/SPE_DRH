import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";

const pageSize = 25;
const periodPattern = /^(\d{4})-(0[1-9]|1[0-2])$/u;
const maxPayrollRecordId = 9223372036854775807n;
const validRecordId = value => {
  if (!/^[1-9]\d{0,18}$/u.test(String(value || ""))) return false;
  return BigInt(value) <= maxPayrollRecordId;
};
const escapeLike = value => value.replace(/[!%_]/gu, "!$&");
const decimalString = value => value === null || value === undefined ? null : String(value);
const dateOnly = value => value instanceof Date ? value.toISOString().slice(0, 10) : value;

export function parsePayrollPeriod(value) {
  const match = periodPattern.exec(value || "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || year > 9999) return null;
  return { year, month, id: `${match[1]}-${match[2]}` };
}

export async function listPayrollPeriods(pool, actor) {
  return inTransaction(pool, async db => {
    const [rows] = await db.execute(`SELECT payroll_period_id, year, month, status
      FROM payroll_periods ORDER BY year DESC, month DESC, payroll_period_id DESC`);
    const periods = rows.map(row => ({ id: `${String(row.year).padStart(4, "0")}-${String(row.month).padStart(2, "0")}`,
      year: Number(row.year), month: Number(row.month), status: row.status }));
    await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "PAYROLL_PERIODS",
      ip: actor.ip || null, description: "Payroll periods read", newValues: { count: periods.length } });
    return { periods };
  });
}

export async function listPayrollRecords(pool, { period, query = "", page = 1 }, actor) {
  const selectedPeriod = parsePayrollPeriod(period);
  if (!selectedPeriod) return { status: 400, error: "Invalid payroll period" };
  if (typeof query !== "string" || query.length > 100 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(query)) {
    return { status: 400, error: "Invalid payroll search" };
  }
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isSafeInteger((page - 1) * pageSize)) {
    return { status: 400, error: "Invalid payroll page" };
  }
  return inTransaction(pool, async db => {
    const search = query.trim();
    const filters = ["pp.year = ?", "pp.month = ?"];
    const args = [selectedPeriod.year, selectedPeriod.month];
    if (search) {
      filters.push("(e.employee_number LIKE ? ESCAPE '!' OR e.first_name LIKE ? ESCAPE '!' OR e.last_name LIKE ? ESCAPE '!')");
      const pattern = `%${escapeLike(search)}%`;
      args.push(pattern, pattern, pattern);
    }
    const where = filters.join(" AND ");
    const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM payroll_records pr
      JOIN payroll_periods pp ON pp.payroll_period_id = pr.payroll_period_id
      JOIN employees e ON e.employee_id = pr.employee_id WHERE ${where}`, args);
    const offset = (page - 1) * pageSize;
    const [rows] = await db.execute(`SELECT CAST(pr.payroll_record_id AS CHAR) AS id,
      e.employee_number AS employeeNumber, e.first_name AS firstName, e.last_name AS lastName, pr.status
      FROM payroll_records pr JOIN payroll_periods pp ON pp.payroll_period_id = pr.payroll_period_id
      JOIN employees e ON e.employee_id = pr.employee_id WHERE ${where}
      ORDER BY e.last_name, e.first_name, pr.payroll_record_id LIMIT ? OFFSET ?`, [...args, pageSize, offset]);
    const records = rows.map(row => ({ id: String(row.id), employeeNumber: row.employeeNumber,
      name: [row.firstName, row.lastName].filter(Boolean).join(" "), status: row.status }));
    await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "PAYROLL_RECORDS",
      ip: actor.ip || null, description: "Payroll records read", newValues: { period: selectedPeriod.id, count: records.length } });
    return { status: 200, records, page, pageSize, total: Number(countRows[0].total) };
  });
}

export async function getPayrollRecord(pool, { recordId }, actor) {
  if (!validRecordId(recordId)) {
    return { status: 404, error: "Payroll record unavailable" };
  }
  return inTransaction(pool, async db => {
    const [rows] = await db.execute(`SELECT CAST(pr.payroll_record_id AS CHAR) AS id,
      pp.year, pp.month, pp.status AS periodStatus,
      pr.status, pr.base_salary AS baseSalary, pr.total_allowances AS totalAllowances,
      pr.total_deductions AS totalDeductions, pr.gross_salary AS grossSalary, pr.net_salary AS netSalary,
      e.employee_number AS employeeNumber, e.first_name AS firstName, e.last_name AS lastName
      FROM payroll_records pr JOIN payroll_periods pp ON pp.payroll_period_id = pr.payroll_period_id
      JOIN employees e ON e.employee_id = pr.employee_id WHERE pr.payroll_record_id = ? LIMIT 1`, [String(recordId)]);
    const row = rows[0];
    if (!row) {
      await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "PAYROLL_RECORD",
        entityId: String(recordId), ip: actor.ip || null, description: "Payroll record read", newValues: { found: false } });
      return { status: 404, error: "Payroll record unavailable" };
    }
    const [elementRows] = await db.execute(`SELECT element_name AS name, element_type AS type, amount
      FROM payroll_elements WHERE payroll_record_id = ? ORDER BY payroll_element_id`, [String(recordId)]);
    const [payslipRows] = await db.execute(`SELECT reference_number AS reference, generated_at AS generatedAt, version
      FROM payslips WHERE payroll_record_id = ? ORDER BY payslip_id DESC`, [String(recordId)]);
    const detail = {
      id: String(row.id), period: { id: `${String(row.year).padStart(4, "0")}-${String(row.month).padStart(2, "0")}`,
        year: Number(row.year), month: Number(row.month), status: row.periodStatus },
      employee: { number: row.employeeNumber, name: [row.firstName, row.lastName].filter(Boolean).join(" ") },
      status: row.status,
      amounts: { baseSalary: decimalString(row.baseSalary), totalAllowances: decimalString(row.totalAllowances),
        totalDeductions: decimalString(row.totalDeductions), grossSalary: decimalString(row.grossSalary), netSalary: decimalString(row.netSalary) },
      elements: elementRows.map(element => ({ name: element.name, type: element.type, amount: decimalString(element.amount) })),
      payslip: payslipRows.map(payslip => ({ reference: payslip.reference, generatedAt: dateOnly(payslip.generatedAt), version: Number(payslip.version) }))
    };
    await appendAudit(db, { userId: actor.userId, action: "READ", entityType: "PAYROLL_RECORD",
      entityId: String(recordId), ip: actor.ip || null, description: "Payroll record detail read",
      newValues: { period: detail.period.id, elements: detail.elements.length, payslips: detail.payslip.length } });
    return { status: 200, record: detail };
  });
}
