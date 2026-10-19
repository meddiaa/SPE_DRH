import { fileURLToPath } from "node:url";
import { openDatabase, databaseConfig } from "./mysql.mjs";
import { createAuditEvidence } from "../lib/audit-evidence.mjs";

export async function exportAuditBatch(db, { afterId = "0", previousHash = "0".repeat(64), limit = 1000, key }) {
  if (!/^(0|[1-9][0-9]{0,18})$/u.test(String(afterId)) || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error("Invalid audit export range");
  const evidence = createAuditEvidence(key);
  evidence.verify([], { afterId, previousHash });
  const [rows] = await db.execute(`SELECT CAST(audit_id AS CHAR) AS audit_id, event FROM audit_export_outbox
    WHERE audit_id > ? ORDER BY audit_id LIMIT ?`, [String(afterId), limit]);
  return rows.map(row => {
    const event = typeof row.event === "string" ? JSON.parse(row.event) : row.event;
    const record = evidence.sign(row.audit_id, event, previousHash);
    previousHash = record.hash;
    return record;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [afterId = "0", previousHash = "0".repeat(64)] = process.argv.slice(2);
  if (process.argv.length > 4 || !/^[A-Za-z0-9+/]{43}=$/u.test(process.env.AUDIT_EXPORT_KEY || "")) throw new Error("Set the independent AUDIT_EXPORT_KEY and supply [afterId previousHash]");
  const key = Buffer.from(process.env.AUDIT_EXPORT_KEY, "base64");
  const db = await openDatabase(databaseConfig());
  try {
    for (const record of await exportAuditBatch(db, { afterId, previousHash, key })) process.stdout.write(`${JSON.stringify(record)}\n`);
  } finally { await db.end(); }
}
