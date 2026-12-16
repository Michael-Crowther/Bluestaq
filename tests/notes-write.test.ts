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

describe("read, update, and delete notes", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("returns the note to its author", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await fetchNote(ada.token, personal, created.id);
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(200);
    expect(body.note).toMatchObject({
      id: created.id,
      teamId: personal,
      authorId: ada.user.id,
      title: "Private",
      body: "Mine",
    });
  });

  it("rejects a note fetched through the wrong team", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const platform = await sharedTeam(ada.token, "Platform");
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await fetchNote(ada.token, platform, created.id);
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect(JSON.stringify(body)).not.toContain("Private");
  });

  it("hides a note from someone who is not a member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await fetchNote(grace.token, personal, created.id);
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect(JSON.stringify(body)).not.toContain("Private");
  });

  it("updates the title and body and moves updatedAt forward", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await patchNote(ada.token, personal, created.id, {
      title: "Next",
      body: "Changed",
      updatedAt: created.updatedAt,
    });
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(200);
    expect(body.note.title).toBe("Next");
    expect(body.note.body).toBe("Changed");
    expect(Date.parse(body.note.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
  });

  it("lets a member update a note the owner wrote", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);
    const created = await note(ada.token, platform, "Shared", "Hello");

    const response = await patchNote(grace.token, platform, created.id, {
      title: "Edited",
      body: "By Grace",
      updatedAt: created.updatedAt,
    });
    const body = (await response.json()) as { note: NoteJson };

    expect(response.status).toBe(200);
    expect(body.note).toMatchObject({
      authorId: ada.user.id,
      title: "Edited",
      body: "By Grace",
    });
  });

  it("leaves a note unchanged when a non-member patches it", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await patchNote(grace.token, personal, created.id, {
      title: "Stolen",
      body: "Nope",
      updatedAt: created.updatedAt,
    });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect(JSON.stringify(body)).not.toContain("Private");

    const following = await fetchNote(ada.token, personal, created.id);
    expect(await following.json()).toMatchObject({
      note: { title: "Private", body: "Mine" },
    });
  });

  it("deletes a note", async () => {
    const ada = await account("ada@example.com", "Ada");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await deleteNote(ada.token, personal, created.id);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect((await fetchNote(ada.token, personal, created.id)).status).toBe(404);
  });

  it("leaves a note in place when a non-member deletes it", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const personal = await personalTeam(ada.token);
    const created = await note(ada.token, personal, "Private", "Mine");

    const response = await deleteNote(grace.token, personal, created.id);
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body).toEqual(notFound);
    expect((await fetchNote(ada.token, personal, created.id)).status).toBe(200);
  });
});

type NoteJson = {
  id: string;
  teamId: string;
  authorId: string;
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
  note: { title?: string; body?: string; updatedAt: string },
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

function deleteNote(token: string, teamId: string, noteId: string) {
  return app.request(`/api/teams/${teamId}/notes/${noteId}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
}
