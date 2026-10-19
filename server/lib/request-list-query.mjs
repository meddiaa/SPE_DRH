export function requestListQuery(url, kind) {
  const params = new URL(url, "http://localhost").searchParams;
  const allowed = kind === "account" ? ["page", "q", "role"] : ["page", "q", "status", ...(kind === "leave" ? ["issued"] : [])];
  if ([...params.keys()].some(key => !allowed.includes(key)) || allowed.some(key => params.getAll(key).length > 1)) return null;
  const page = params.get("page") || "1", q = params.get("q") || "", status = params.get("status") || "";
  const statuses = kind === "leave" ? ["", "submitted", "approved", "rejected"] : ["", "submitted", "in_progress", "approved", "issued", "rejected"];
  if (!/^[1-9][0-9]{0,5}$/u.test(page) || q.length > 100 || /[\p{Cc}\p{Cf}]/u.test(q) || !statuses.includes(status) ||
      (params.has("issued") && params.get("issued") !== "1")) return null;
  if (kind === "account") {
    const role = params.get("role") || "";
    return ["", "admin", "hr", "employee"].includes(role) ? { page: Number(page), pageSize: 25, q: q.trim(), role } : null;
  }
  return { page: Number(page), pageSize: 25, q: q.trim(), status, issued: params.get("issued") === "1" };
}
