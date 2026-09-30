import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { databaseConfig, openDatabase } from "./mysql.mjs";
import { assertMigrated } from "./migrate.mjs";
import { importPersonnel } from "./personnel-import.mjs";

function options(args) {
  const result = { apply: false };
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];
    if (option === "--apply") { result.apply = true; continue; }
    const name = { "--directions": "directionsPath", "--employees": "employeesPath", "--source": "sourceLabel" }[option];
    if (!name || result[name] || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new Error("Usage: npm run db:import-personnel -- --directions PATH --employees PATH --source LABEL [--apply]");
    }
    result[name] = args[++index];
  }
  if (!result.directionsPath || !result.employeesPath || !result.sourceLabel) {
    throw new Error("Directions CSV, employees CSV, and source label are required");
  }
  return result;
}

async function readCsv(path) {
  const absolute = resolve(path);
  const file = await stat(absolute);
  if (!file.isFile() || file.size > 25 * 1024 * 1024) throw new Error("CSV must be a file of at most 25 MB");
  const bytes = await readFile(absolute);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

try {
  const config = options(process.argv.slice(2));
  if (config.apply && process.env.DB_SEED_DEMO === "1") {
    throw new Error("Set DB_SEED_DEMO=0 and use a dedicated database before applying an authoritative personnel import");
  }
  const [directionsCsv, employeesCsv] = await Promise.all([
    readCsv(config.directionsPath), readCsv(config.employeesPath)
  ]);
  const pool = await openDatabase(databaseConfig());
  try {
    await assertMigrated(pool);
    const result = await importPersonnel(pool, { directionsCsv, employeesCsv,
      sourceLabel: config.sourceLabel, apply: config.apply });
    console.log(JSON.stringify({ mode: config.apply ? "applied" : "dry-run", ...result }));
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
