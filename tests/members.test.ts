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

describe("members", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("adds an existing user to a shared team", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");

    const response = await addMember(ada.token, platform, "grace@example.com");
    const body = (await response.json()) as { member: { userId: string; role: string } };

    expect(response.status).toBe(201);
    expect(body.member).toMatchObject({
      userId: grace.user.id,
      name: "Grace",
      email: "grace@example.com",
      role: "member",
    });

    const graceTeams = await listTeams(grace.token);
    const adaPersonal = (await listTeams(ada.token)).teams.find((team) => team.personal);
    expect(graceTeams.teams.map((team) => team.id)).toContain(platform);
    expect(graceTeams.teams.map((team) => team.id)).not.toContain(adaPersonal?.id);
  });

  it("tells an owner when the email has no account", async () => {
    const ada = await account("ada@example.com", "Ada");
    const platform = await sharedTeam(ada.token, "Platform");

    const response = await addMember(ada.token, platform, "nobody@example.com");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "No account with that email." },
    });
  });

  it("rejects a duplicate member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);

    const response = await addMember(ada.token, platform, "grace@example.com");

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "CONFLICT" } });
  });

  it("refuses a member who is not the owner", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const nico = await account("nico@example.com", "Nico");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);
    const before = await teamMembers(ada.token, platform);

    const response = await addMember(grace.token, platform, "nico@example.com");

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Only an owner can change members." },
    });
    expect(await teamMembers(ada.token, platform)).toEqual(before);
    expect(before.map((member) => member.userId)).not.toContain(nico.user.id);
  });

  it("hides the team from a caller who is not a member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");

    const existing = await addMember(grace.token, platform, "ada@example.com");
    const missing = await addMember(grace.token, platform, "nobody@example.com");
    const existingBody = await existing.json();
    const missingBody = await missing.json();

    expect(existing.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(existingBody).toEqual(missingBody);
    expect(existingBody).toEqual(notFound);
  });

  it("refuses to add a member to a personal team", async () => {
    const ada = await account("ada@example.com", "Ada");
    await account("grace@example.com", "Grace");
    const personal = (await listTeams(ada.token)).teams.find((team) => team.personal);
    if (!personal) {
      throw new Error("expected a personal team");
    }

    const response = await addMember(ada.token, personal.id, "grace@example.com");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "CONFLICT", message: "Create a team to share notes." },
    });
    expect(await teamMembers(ada.token, personal.id)).toHaveLength(1);
  });

  it("removes a member", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);

    const response = await removeMember(ada.token, platform, grace.user.id);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const following = await app.request(`/api/teams/${platform}`, {
      headers: { authorization: `Bearer ${grace.token}` },
    });
    expect(following.status).toBe(404);
  });

  it("refuses to remove the last owner", async () => {
    const ada = await account("ada@example.com", "Ada");
    const platform = await sharedTeam(ada.token, "Platform");

    const response = await removeMember(ada.token, platform, ada.user.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "CONFLICT", message: "A team needs an owner." },
    });
    expect(await teamMembers(ada.token, platform)).toEqual([
      expect.objectContaining({ userId: ada.user.id, role: "owner" }),
    ]);
  });

  it("refuses a member removing the owner", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    const platform = await sharedTeam(ada.token, "Platform");
    expect((await addMember(ada.token, platform, "grace@example.com")).status).toBe(201);

    const response = await removeMember(grace.token, platform, ada.user.id);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Only an owner can change members." },
    });
    expect(await teamMembers(ada.token, platform)).toEqual(
      expect.arrayContaining([expect.objectContaining({ userId: ada.user.id, role: "owner" })]),
    );
  });

  it("stops the owner of one team from adding a member to another", async () => {
    const ada = await account("ada@example.com", "Ada");
    const grace = await account("grace@example.com", "Grace");
    await account("nico@example.com", "Nico");
    await sharedTeam(ada.token, "Platform");
    const library = await sharedTeam(grace.token, "Library");
    const before = await teamMembers(grace.token, library);

    const response = await addMember(ada.token, library, "nico@example.com");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(notFound);
    expect(await teamMembers(grace.token, library)).toEqual(before);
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

function removeMember(token: string, teamId: string, userId: string) {
  return app.request(`/api/teams/${teamId}/members/${userId}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
}

async function listTeams(token: string) {
  const response = await app.request("/api/teams", {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    teams: Array<{ id: string; personal: boolean }>;
  };
}

async function teamMembers(token: string, teamId: string) {
  const response = await app.request(`/api/teams/${teamId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    members: Array<{ userId: string; role: string }>;
  };
  return body.members;
}
