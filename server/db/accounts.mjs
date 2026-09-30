import { randomBytes } from "node:crypto";
import { inTransaction } from "./mysql.mjs";
import { appendAudit, appendWorkflow } from "./audit.mjs";

const normal = value => String(value || "").normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("fr");
const iso = value => value instanceof Date ? value.toISOString() : value;
const applicationFrom = row => row && ({
  applicationId: row.application_id, requestId: row.request_id,
  employeeNumber: row.employee_number, employeeNumberKey: row.employee_number.toUpperCase(),
  firstName: row.first_name, lastName: row.last_name,
  dateOfBirth: row.date_of_birth instanceof Date ? row.date_of_birth.toISOString().slice(0, 10) : row.date_of_birth,
  email: row.email, phone: row.phone, passwordHash: row.password_hash,
  status: row.status.toLowerCase(), rejectionReason: row.rejection_reason,
  submittedAt: iso(row.submitted_at), roleId: row.role_name || null
});

function usersFromRows(rows) {
  const users = new Map();
  for (const row of rows) {
    let account = users.get(row.user_id);
    if (!account) {
      const role = row.role_name;
      const user = {
        id: row.public_id || String(row.user_id), username: row.username,
        role, roleId: role, roleName: row.role_description || role,
        permissions: [], displayName: row.display_name ||
          [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        ...(row.employee_number ? { employeeNumber: row.employee_number } : {})
      };
      account = { userId: row.user_id, employeeId: row.employee_id,
        encodedHash: row.password_hash, accountStatus: row.account_status, user };
      users.set(row.user_id, account);
    }
    if (row.permission_code && !account.user.permissions.includes(row.permission_code)) account.user.permissions.push(row.permission_code);
  }
  return [...users.values()];
}

const userQuery = `SELECT u.user_id, u.username, u.password_hash, u.employee_id, u.account_status,
    e.employee_number, e.first_name, e.last_name, p.public_id, p.display_name,
    r.role_name, r.description AS role_description, perm.permission_code
  FROM users u
  LEFT JOIN employees e ON e.employee_id = u.employee_id
  LEFT JOIN user_profiles p ON p.user_id = u.user_id
  LEFT JOIN user_roles ur ON ur.user_id = u.user_id
  LEFT JOIN roles r ON r.role_id = ur.role_id
  LEFT JOIN role_permissions rp ON rp.role_id = r.role_id
  LEFT JOIN permissions perm ON perm.permission_id = rp.permission_id`;

export async function findAccount(db, username) {
  const [rows] = await db.execute(`${userQuery} WHERE u.username = ? ORDER BY perm.permission_code`, [username]);
  return usersFromRows(rows)[0] || null;
}

export async function findAccountById(db, userId) {
  const [rows] = await db.execute(`${userQuery} WHERE u.user_id = ? ORDER BY perm.permission_code`, [userId]);
  return usersFromRows(rows)[0] || null;
}

export async function listAccounts(db) {
  const [rows] = await db.query(`${userQuery} ORDER BY u.user_id, perm.permission_code`);
  return usersFromRows(rows).map(account => account.user);
}

export async function findApplicationForLogin(db, email) {
  const [rows] = await db.execute(`SELECT * FROM account_applications
    WHERE email = ? AND status IN ('PENDING', 'REJECTED')
    ORDER BY application_id DESC LIMIT 1`, [email]);
  return applicationFrom(rows[0]) || null;
}

export async function listApplications(db) {
  const [rows] = await db.query(`SELECT a.*, r.role_name FROM account_applications a
    LEFT JOIN roles r ON r.role_id = a.role_id ORDER BY a.submitted_at DESC, a.application_id DESC`);
  return rows.map(applicationFrom);
}

export async function submitApplication(pool, details, encodedHash, ip) {
  const requestId = randomBytes(24).toString("base64url");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await inTransaction(pool, async db => {
      const [existing] = await db.execute(`SELECT u.user_id FROM users u
        LEFT JOIN employees e ON e.employee_id = u.employee_id
        WHERE u.username = ? OR e.employee_number = ? LIMIT 1`,
      [details.email, details.employeeNumber]);
      if (existing.length) {
        await appendAudit(db, { action: "CREATE", entityType: "ACCOUNT_APPLICATION", ip,
          status: "FAILED", description: "Duplicate identity application received" });
        return;
      }
      await db.execute(`UPDATE account_applications SET password_hash = NULL
        WHERE email = ? AND status = 'REJECTED'`, [details.email]);
      const [result] = await db.execute(`INSERT INTO account_applications
        (request_id, employee_number, first_name, last_name, date_of_birth,
          email, phone, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [requestId, details.employeeNumber, details.firstName, details.lastName,
        details.dateOfBirth, details.email, details.phone, encodedHash]);
      await appendAudit(db, { action: "CREATE", entityType: "ACCOUNT_APPLICATION",
        entityId: result.insertId, ip, description: "Account application submitted" });
      });
      break;
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") break;
      if (error.code !== "ER_LOCK_DEADLOCK" || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 10 + Math.floor(Math.random() * 30)));
    }
  }
  return { requestId, status: "pending" };
}

export async function reviewApplication(pool, { requestId, decision, roleId, reason, reviewerId, ip }) {
  return inTransaction(pool, async db => {
    const [rows] = await db.execute("SELECT * FROM account_applications WHERE request_id = ? FOR UPDATE", [requestId]);
    if (!rows.length || rows[0].status !== "PENDING") return { status: 404 };
    const application = applicationFrom(rows[0]);
    if (decision === "approve") {
      const [employees] = await db.execute("SELECT * FROM employees WHERE employee_number = ? FOR UPDATE", [application.employeeNumber]);
      const employee = employees[0];
      const dob = employee?.date_of_birth instanceof Date ? employee.date_of_birth.toISOString().slice(0, 10) : employee?.date_of_birth;
      if (!employee || normal(employee.first_name) !== normal(application.firstName) ||
          normal(employee.last_name) !== normal(application.lastName) || dob !== application.dateOfBirth ||
          normal(employee.email) !== normal(application.email)) return { status: 409, error: "employee_record_mismatch" };
      const [roles] = await db.execute("SELECT role_id FROM roles WHERE role_name = ?", [roleId]);
      if (!roles.length) return { status: 400 };
      const [existing] = await db.execute("SELECT user_id FROM users WHERE username = ? OR employee_id = ? LIMIT 1 FOR UPDATE", [application.email, employee.employee_id]);
      if (existing.length) return { status: 409, error: "account_already_exists" };
      const [created] = await db.execute(`INSERT INTO users (username, password_hash, employee_id)
        VALUES (?, ?, ?)`, [application.email, application.passwordHash, employee.employee_id]);
      await db.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [created.insertId, roles[0].role_id]);
      await db.execute("INSERT INTO user_profiles (user_id, public_id, display_name) VALUES (?, ?, ?)",
        [created.insertId, `registration-${requestId}`, `${employee.first_name} ${employee.last_name}`]);
      await db.execute(`UPDATE account_applications SET status = 'APPROVED', employee_id = ?, role_id = ?,
        reviewed_by_user_id = ?, reviewed_at = UTC_TIMESTAMP(3), password_hash = NULL WHERE application_id = ?`,
      [employee.employee_id, roles[0].role_id, reviewerId, application.applicationId]);
    } else {
      await db.execute(`UPDATE account_applications SET status = 'REJECTED', rejection_reason = ?,
        reviewed_by_user_id = ?, reviewed_at = UTC_TIMESTAMP(3) WHERE application_id = ?`,
      [reason, reviewerId, application.applicationId]);
    }
    await appendWorkflow(db, { entityType: "ACCOUNT_APPLICATION", entityId: application.applicationId,
      userId: reviewerId, action: decision === "approve" ? "APPROVED" : "REJECTED",
      comments: decision === "reject" ? reason : null });
    await appendAudit(db, { userId: reviewerId, action: decision === "approve" ? "APPROVE" : "REJECT",
      entityType: "ACCOUNT_APPLICATION", entityId: application.applicationId, ip,
      description: `Account application ${decision === "approve" ? "approved" : "rejected"}` });
    return { status: 200, body: { requestId, status: decision === "approve" ? "approved" : "rejected" } };
  });
}
