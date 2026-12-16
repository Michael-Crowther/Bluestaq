import { existsSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase } from "../src/db/client";
import { notes, teams, users } from "../src/db/schema";
import { seedAccounts, seedDatabase } from "../src/db/seed";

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

describe("seed", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("signs in Ada and Grace and keeps Ada's personal note hidden", async () => {
    await seedDatabase(db);

    const ada = await login(seedAccounts.ada.email, seedAccounts.ada.password);
    const grace = await login(seedAccounts.grace.email, seedAccounts.grace.password);
    const adaTeams = await teamList(ada.token);
    const graceTeams = await teamList(grace.token);

    expect(ada.user.email).toBe("ada@example.com");
    expect(grace.user.email).toBe("grace@example.com");
    expect(adaTeams).toHaveLength(2);
    expect(adaTeams).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Ada", personal: true, role: "owner" }),
        expect.objectContaining({ name: "Platform", personal: false, role: "owner" }),
      ]),
    );
    expect(graceTeams).toHaveLength(2);
    expect(graceTeams).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Grace", personal: true, role: "owner" }),
        expect.objectContaining({ name: "Platform", personal: false, role: "member" }),
      ]),
    );

    const personal = adaTeams.find((team) => team.personal);
    const platform = adaTeams.find((team) => team.name === "Platform");
    if (!personal || !platform) {
      throw new Error("expected Ada's personal team and Platform");
    }
    const personalNotes = await noteList(ada.token, personal.id);
    const platformNotes = await noteList(ada.token, platform.id);
    const personalNote = personalNotes[0];
    const platformNote = platformNotes[0];
    if (!personalNote || !platformNote) {
      throw new Error("expected a note on each seeded team");
    }

    const hidden = await app.request(`/api/teams/${personal.id}/notes/${personalNote.id}`, {
      headers: { authorization: `Bearer ${grace.token}` },
    });
    const hiddenBody = await hidden.json();
    expect(hidden.status).toBe(404);
    expect(hiddenBody).toEqual(notFound);
    expect(JSON.stringify(hiddenBody)).not.toContain(personalNote.title);

    const shared = await app.request(`/api/teams/${platform.id}/notes/${platformNote.id}`, {
      headers: { authorization: `Bearer ${ada.token}` },
    });
    expect(shared.status).toBe(200);
    expect(await shared.json()).toMatchObject({
      note: { id: platformNote.id, title: platformNote.title },
    });
  });

  it("leaves one of each record when it runs again", async () => {
    await seedDatabase(db);
    await seedDatabase(db);

    const ada = await db.select({ id: users.id }).from(users).where(eq(users.email, "ada@example.com"));
    const grace = await db.select({ id: users.id }).from(users).where(eq(users.email, "grace@example.com"));
    const platform = await db
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.name, "Platform"), eq(teams.personal, false)));
    const platformNotes = platform[0]
      ? await db.select({ id: notes.id }).from(notes).where(eq(notes.teamId, platform[0].id))
      : [];

    expect(ada).toHaveLength(1);
    expect(grace).toHaveLength(1);
    expect(platform).toHaveLength(1);
    expect(platformNotes).toHaveLength(1);
  });
});

async function login(email: string, password: string) {
  const response = await app.request("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    token: string;
    user: { id: string; email: string; name: string };
  };
}

async function teamList(token: string) {
  const response = await app.request("/api/teams", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    teams: Array<{ id: string; name: string; personal: boolean; role: string }>;
  };
  return body.teams;
}

async function noteList(token: string, teamId: string) {
  const response = await app.request(`/api/teams/${teamId}/notes`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    notes: Array<{ id: string; title: string }>;
  };
  return body.notes;
}
