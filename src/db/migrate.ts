import { existsSync } from "node:fs";
import { applyMigrations } from "./apply-migrations";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

await applyMigrations(connectionString);
console.log("Migrations applied");
