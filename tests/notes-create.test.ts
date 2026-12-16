import { existsSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase } from "../src/db/client";
import { notes } from "../src/db/schema";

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

describe("create and list notes", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("lets a member create a note on the team", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);

    const response = await createNote(grace.token, platform, { title: "Shared", body: "Hello" });
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(201);
    expect(body.note).toMatchObject({
      teamId: platform,
      authorId: grace.user.id,
      title: "Shared",
      body: "Hello",
    });
    expect(body.note.id).toEqual(expect.any(String));
  });

  it("lets the owner create a note on the personal team", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);

    const response = await createNote(ada.token, personal, { title: "Private", body: "Mine" });
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(201);
    expect(body.note).toMatchObject({
      teamId: personal,
      authorId: ada.user.id,
      title: "Private",
      body: "Mine",
    });
  });

  it("lists a team's notes by updatedAt, then id", async () => {
    const ada = await account("ada@example.com", "Ada");
    const platform = await sharedTeam(ada.token, "Platform");
    const first = await noteId(ada.token, platform, "First");
    const second = await noteId(ada.token, platform, "Second");
    const third = await noteId(ada.token, platform, "Third");
    const later = new Date("2026-02-01T00:00:00.000Z");
    const earlier = new Date("2026-01-01T00:00:00.000Z");
    await db.update(notes).set({ updatedAt: later }).where(inArray(notes.id, [first, second]));
    await db.update(notes).set({ updatedAt: earlier }).where(eq(notes.id, third));

    const listed = await listNotes(ada.token, platform);
    const tied = [first, second].sort((left, right) => (left < right ? 1 : left > right ? -1 : 0));

    expect(listed.notes.map((note) => note.id)).toEqual([...tied, third]);
  });

  it("keeps another team's notes off this team's list", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);
    await noteId(ada.token, platform, "Shared");
    const gracePersonal = await personalTeam(grace.token);

    const listed = await listNotes(grace.token, gracePersonal);

    expect(listed.notes.map((note) => note.title)).not.toContain("Shared");
  });

  it("hides the list from someone who is not a member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const personal = await personalTeam(ada.token);
    await noteId(ada.token, personal, "Private");

    const response = await app.request(`/api/teams/${personal}/notes`, {
      headers: { authorization: `Bearer ${grace.token}` },
    });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect(JSON.stringify(body)).not.toContain("Private");
  });

  it("requires a session", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);

    const created = await createNote(undefined, personal, { title: "Private", body: "" });
    const listed = await app.request(`/api/teams/${personal}/notes`);

    expect(created.status).toBe(401);
    expect(listed.status).toBe(401);
    expect(await created.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
    expect(await listed.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a blank title, a long title, and a long body", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const cases = [
      { title: "   ", body: "Hello" },
      { title: "a".repeat(201), body: "Hello" },
      { title: "Hello", body: "a".repeat(50_001) },
    ];

    for (const input of cases) {
      const response = await createNote(ada.token, personal, input);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION" } });
    }
  });

  it("allows an empty body", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);

    const response = await createNote(ada.token, personal, { title: "Hello", body: "" });
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(201);
    expect(body.note.body).toBe("");
    expect(body.note.title).toBe("Hello");
  });
});

type NoteJson = {
  id: string;
  teamId: string;
  authorId: string;
  title: string;
  body: string;
};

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

async function sharedTeam(token: string, name: string) {
  const response = await app.request("/api/teams", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { team: { id: string } };
  return body.team.id;
}

async function personalTeam(token: string) {
  const response = await app.request("/api/teams", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { teams: Array<{ id: string; personal: boolean }> };
  const personal = body.teams.find((team) => team.personal);
  if (!personal) {
    throw new Error("expected a personal team");
  }
  return personal.id;
}

function addMember(token: string, teamId: string, email: string) {
  return app.request(`/api/teams/${teamId}/members`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ email }),
  });
}

function createNote(
  token: string | undefined,
  teamId: string,
  note: { title: string; body: string },
) {
  return app.request(`/api/teams/${teamId}/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(note),
  });
}

async function noteId(token: string, teamId: string, title: string) {
  const response = await createNote(token, teamId, { title, body: title });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { note: { id: string } };
  return body.note.id;
}

async function listNotes(token: string, teamId: string) {
  const response = await app.request(`/api/teams/${teamId}/notes`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { notes: NoteJson[] };
}
