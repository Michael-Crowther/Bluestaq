import { existsSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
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

describe("conflicts, search, and limit", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("rejects a patch without updatedAt", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await patchNote(ada.token, personal, created.id, {
      title: "Next",
      body: "Changed",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "VALIDATION" } });
  });

  it("rejects a stale updatedAt and keeps the stored note", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await patchNote(ada.token, personal, created.id, {
      title: "Next",
      body: "Changed",
      updatedAt: "2020-01-01T00:00:00.000Z",
    });
    const body = (await response.json()) as {
      error: { code: string; message: string };
      note: NoteJson;
    };

    expect(response.status).toBe(409);
    expect(body.error).toEqual({
      code: "CONFLICT",
      message: "This note was updated. Reload it and try again.",
    });
    expect(body.note).toMatchObject({ title: "Private", body: "Mine" });

    const stored = await fetchNote(ada.token, personal, created.id);
    expect(await stored.json()).toMatchObject({ note: { title: "Private", body: "Mine" } });

    const retry = await patchNote(ada.token, personal, created.id, {
      title: "Next",
      body: "Changed",
      updatedAt: body.note.updatedAt,
    });
    const saved = (await retry.json()) as { note: NoteJson };

    expect(retry.status).toBe(200);
    expect(saved.note).toMatchObject({ title: "Next", body: "Changed" });
  });

  it("returns the most recently updated notes up to the limit", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const oldest = await note(ada.token, personal, "Oldest", "");
    const middle = await note(ada.token, personal, "Middle", "");
    const newest = await note(ada.token, personal, "Newest", "");
    await db.update(notes).set({ updatedAt: new Date("2026-01-01T00:00:00.000Z") }).where(eq(notes.id, oldest.id));
    await db.update(notes).set({ updatedAt: new Date("2026-02-01T00:00:00.000Z") }).where(eq(notes.id, middle.id));
    await db.update(notes).set({ updatedAt: new Date("2026-03-01T00:00:00.000Z") }).where(eq(notes.id, newest.id));

    const listed = await listNotes(ada.token, personal, "limit=2");

    expect(listed.notes.map((item) => item.id)).toEqual([newest.id, middle.id]);
  });

  it("rejects a limit below 1 or above 100", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);

    for (const limit of ["0", "101"]) {
      const response = await app.request(`/api/teams/${personal}/notes?limit=${limit}`, {
        headers: { authorization: `Bearer ${ada.token}` },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION" } });
    }
  });

  it("matches a title and ignores the body", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    await note(ada.token, personal, "Planning notes", "");
    await note(ada.token, personal, "Other", "plan");

    const listed = await listNotes(ada.token, personal, "q=plan");

    expect(listed.notes.map((item) => item.title)).toEqual(["Planning notes"]);
  });

  it("does not search another team's titles", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const personal = await personalTeam(ada.token);
    const gracePersonal = await personalTeam(grace.token);
    await note(ada.token, personal, "Planning notes", "");

    const listed = await listNotes(grace.token, gracePersonal, "q=plan");

    expect(listed.notes).toEqual([]);
  });

  it("treats percent and underscore in a title query as literal characters", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    await note(ada.token, personal, "100% done", "");
    await note(ada.token, personal, "other", "");

    const matched = await listNotes(ada.token, personal, "q=%25%20done");
    const wildcard = await listNotes(ada.token, personal, "q=%25");

    expect(matched.notes.map((item) => item.title)).toEqual(["100% done"]);
    expect(wildcard.notes.map((item) => item.title)).not.toContain("other");
  });
});

type NoteJson = {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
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

async function note(token: string, teamId: string, title: string, body: string) {
  const response = await app.request(`/api/teams/${teamId}/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ title, body }),
  });
  expect(response.status).toBe(201);
  const payload = (await response.json()) as { note: NoteJson };
  return payload.note;
}

function fetchNote(token: string, teamId: string, noteId: string) {
  return app.request(`/api/teams/${teamId}/notes/${noteId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

function patchNote(
  token: string,
  teamId: string,
  noteId: string,
  note: { title?: string; body?: string; updatedAt?: string },
) {
  return app.request(`/api/teams/${teamId}/notes/${noteId}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(note),
  });
}

async function listNotes(token: string, teamId: string, query = "") {
  const response = await app.request(`/api/teams/${teamId}/notes${query ? `?${query}` : ""}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { notes: NoteJson[] };
}
