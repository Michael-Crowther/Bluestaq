import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase } from "../src/db/client";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) {
  throw new Error("TEST_DATABASE_URL is required");
}

const { db, pool } = createDatabase(connectionString);
const app = createApp(db);

describe("personal team", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates an owner team named for the user", async () => {
    const ada = await signup("ada@example.com", "Ada");
    const body = await teams(ada.token);

    expect(body.teams).toHaveLength(1);
    expect(body.teams[0]).toMatchObject({
      personal: true,
      role: "owner",
      name: "Ada",
    });
    expect(body.teams[0]?.id).toEqual(expect.any(String));
  });

  it("gives each account a different team", async () => {
    const ada = await signup("ada@example.com", "Ada");
    const grace = await signup("grace@example.com", "Grace");
    const adaTeams = await teams(ada.token);
    const graceTeams = await teams(grace.token);

    expect(adaTeams.teams).toHaveLength(1);
    expect(graceTeams.teams).toHaveLength(1);
    expect(adaTeams.teams[0]?.id).not.toBe(graceTeams.teams[0]?.id);
    expect(graceTeams.teams[0]).toMatchObject({
      personal: true,
      role: "owner",
      name: "Grace",
    });
  });
});

async function signup(email: string, name: string) {
  const response = await app.request("/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password-ada", name }),
  });
  return (await response.json()) as { token: string };
}

async function teams(token: string) {
  const response = await app.request("/api/teams", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    teams: Array<{ id: string; name: string; personal: boolean; role: string }>;
  };
}
