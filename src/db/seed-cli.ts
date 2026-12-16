import { existsSync } from "node:fs";
import { databaseFromEnv } from "./client";
import { seedDatabase } from "./seed";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const { db, pool } = databaseFromEnv();

try {
  await seedDatabase(db);
  console.log("Seed applied");
} finally {
  await pool.end();
}
