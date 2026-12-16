import { randomUUID } from "node:crypto";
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

const notFound = { error: { code: "NOT_FOUND", message: "Not found." } };

describe("teams", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates a shared team owned by the caller", async () => {
    const ada = await account("ada@example.com", "Ada");

    const response = await create(ada.token, "Platform");
    const body = (await response.json()) as {
      team: { id: string; name: string; personal: boolean; role: string };
    };

    expect(response.status).toBe(201);
    expect(body.team).toMatchObject({
      name: "Platform",
      personal: false,
      role: "owner",
    });
  });

  it("requires a session to create a team", async () => {
    const response = await create(undefined, "Platform");

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects an empty name and a name longer than 80", async () => {
    const ada = await account("ada@example.com", "Ada");

    for (const name of ["", "a".repeat(81)]) {
      const response = await create(ada.token, name);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION" } });
    }
  });

  it("lists only the caller's teams", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const created = await create(ada.token, "Platform");
    const team = (await created.json()) as { team: { id: string } };

    const adaTeams = await list(ada.token);
    const graceTeams = await list(grace.token);

    expect(adaTeams.teams).toHaveLength(2);
    expect(adaTeams.teams).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Ada", personal: true, role: "owner" }),
        expect.objectContaining({ id: team.team.id, name: "Platform", personal: false, role: "owner" }),
      ]),
    );
    expect(graceTeams.teams.map((item) => item.id)).not.toContain(team.team.id);
    expect(graceTeams.teams).toHaveLength(1);
  });

  it("returns the team and its owner", async () => {
    const ada = await account("ada@example.com", "Ada");
    const created = await create(ada.token, "Platform");
    const team = (await created.json()) as { team: { id: string } };

    const response = await app.request(`/api/teams/${team.team.id}`, {
      headers: { authorization: `Bearer ${ada.token}` },
    });
    const body = (await response.json()) as {
      team: { id: string; role: string };
      members: Array<{ userId: string; name: string; email: string; role: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.team).toMatchObject({ id: team.team.id, name: "Platform", role: "owner" });
    expect(body.members).toEqual([
      { userId: ada.user.id, name: "Ada", email: "ada@example.com", role: "owner" },
    ]);
  });

  it("hides a team from someone who is not a member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const created = await create(ada.token, "Platform");
    const team = (await created.json()) as { team: { id: string } };

    const response = await app.request(`/api/teams/${team.team.id}`, {
      headers: { authorization: `Bearer ${grace.token}` },
    });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect(JSON.stringify(body)).not.toContain("Platform");
  });

  it("returns the same not found for an unknown id", async () => {
    const ada = await account("ada@example.com", "Ada");

    const response = await app.request(`/api/teams/${randomUUID()}`, {
      headers: { authorization: `Bearer ${ada.token}` },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(notFound);
  });
});

async function account(email: string, name: string) {
  const response = await app.request("/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password-ada", name }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    token: string;
    user: { id: string; email: string; name: string };
  };
}

function create(token: string | undefined, name: string) {
  return app.request("/api/teams", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ name }),
  });
}

async function list(token: string) {
  const response = await app.request("/api/teams", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    teams: Array<{ id: string; name: string; personal: boolean; role: string }>;
  };
}
