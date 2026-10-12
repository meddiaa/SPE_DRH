import { inTransaction } from "./mysql.mjs";
import { appendAudit } from "./audit.mjs";

// Sensitive reads are delivered only after their audit entry commits.
// Query strings and returned personal data are deliberately excluded.
export function auditedRead(pool, actor, reader) {
  return inTransaction(pool, async db => {
    const result = await reader(db);
    await appendAudit(db, { ...actor, action: "READ", description: "Authorized data read" });
    return result;
  });
}
