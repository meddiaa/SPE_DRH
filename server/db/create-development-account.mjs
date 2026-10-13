import { randomBytes } from "node:crypto";
import { databaseConfig, openDatabase } from "./mysql.mjs";
import { assertMigrated } from "./migrate.mjs";
import { createDevelopmentAccount } from "./development-account.mjs";

function options(args) {
  const result = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = { "--employee-number": "employeeNumber", "--username": "username" }[args[index]];
    if (!key || result[key] || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new Error("Usage: npm run db:create-development-account -- --employee-number NUMBER --username EMAIL");
    }
    result[key] = args[++index];
  }
  if (!result.employeeNumber || !result.username) {
    throw new Error("Usage: npm run db:create-development-account -- --employee-number NUMBER --username EMAIL");
  }
  return result;
}

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to create a development account when NODE_ENV=production");
  process.exitCode = 1;
} else {
  try {
    const config = options(process.argv.slice(2));
    const password = `Dev-${randomBytes(30).toString("base64url")}`;
    const pool = await openDatabase(databaseConfig());
    try {
      await assertMigrated(pool);
      const account = await createDevelopmentAccount(pool, { ...config, password });
      console.log(JSON.stringify({ ...account, password }));
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
