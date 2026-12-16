import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase, databaseFromEnv } from "../src/db/client";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

describe("database env", () => {
  it("throws when DATABASE_URL is missing", () => {
    expect(() => databaseFromEnv({})).toThrow(/DATABASE_URL/);
  });
});

describe("migrations", () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) {
    throw new Error("TEST_DATABASE_URL is required");
  }

  const { db, pool } = createDatabase(connectionString);

  afterAll(async () => {
    await pool.end();
  });

  it("applies migrations", async () => {
    await expect(applyMigrations(connectionString)).resolves.toBeUndefined();
  });

  it("applies migrations again", async () => {
    await expect(applyMigrations(connectionString)).resolves.toBeUndefined();
  });

  it("selects 1", async () => {
    const result = await db.execute(sql`select 1 as value`);
    expect(result.rows[0]?.value).toBe(1);
  });
});
