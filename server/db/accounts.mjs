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

const userQuery = `SELECT u.user_id, u.username, u.employee_id, u.account_status,
    e.employee_number, e.first_name, e.last_name, p.public_id, p.display_name,
    r.role_name, r.description AS role_description, perm.permission_code
  FROM users u
  LEFT JOIN employees e ON e.employee_id = u.employee_id
  LEFT JOIN user_profiles p ON p.user_id = u.user_id
  LEFT JOIN user_roles ur ON ur.user_id = u.user_id
  LEFT JOIN roles r ON r.role_id = ur.role_id
  LEFT JOIN role_permissions rp ON rp.role_id = r.role_id
  LEFT JOIN permissions perm ON perm.permission_id = rp.permission_id`;

export async function findAccount(db, username, { lock = false } = {}) {
  const [rows] = await db.execute(`${userQuery.replace("SELECT ", "SELECT u.password_hash, ")} WHERE u.username = ? ORDER BY perm.permission_code${lock ? " LOCK IN SHARE MODE" : ""}`, [username]);
  return usersFromRows(rows)[0] || null;
}

export async function findAccountById(db, userId, { lock = false } = {}) {
  const [rows] = await db.execute(`${userQuery} WHERE u.user_id = ? ORDER BY perm.permission_code${lock ? " LOCK IN SHARE MODE" : ""}`, [userId]);
  return usersFromRows(rows)[0] || null;
}

export async function pageAccounts(db, { page = 1, pageSize = 25, q = "", role = "" } = {}) {
  const joins = `FROM users u LEFT JOIN employees e ON e.employee_id = u.employee_id
    LEFT JOIN user_profiles p ON p.user_id = u.user_id LEFT JOIN user_roles ur ON ur.user_id = u.user_id
    LEFT JOIN roles r ON r.role_id = ur.role_id`;
  const clauses = [], args = [];
  if (q) { clauses.push("INSTR(LOWER(CONCAT_WS(' ', u.username, p.display_name, e.first_name, e.last_name)), LOWER(?)) > 0"); args.push(q); }
  if (role) { clauses.push("r.role_name = ?"); args.push(role); }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const [[total]] = await db.query("SELECT COUNT(*) AS total FROM users");
  const [[count]] = await db.execute(`SELECT COUNT(DISTINCT u.user_id) AS total ${joins}${where}`, args);
  const [ids] = await db.execute(`SELECT DISTINCT u.user_id ${joins}${where} ORDER BY u.user_id LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]);
  const [rows] = ids.length ? await db.execute(`${userQuery} WHERE u.user_id IN (${ids.map(() => "?").join(",")}) ORDER BY u.user_id, perm.permission_code`, ids.map(row => row.user_id)) : [[]];
  return { users: usersFromRows(rows).map(account => account.user), page, pageSize, total: Number(count.total),
    totalAccounts: Number(total.total), pageCount: Math.ceil(Number(count.total) / pageSize) };
}
