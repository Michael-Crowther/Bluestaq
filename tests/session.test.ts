import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase } from "../src/db/client";
import { sessions } from "../src/db/schema";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) {
  throw new Error("TEST_DATABASE_URL is required");
}

const start = new Date("2026-01-01T00:00:00.000Z");
const sessionMs = 30 * 24 * 60 * 60 * 1000;

const { db, pool } = createDatabase(connectionString);
let now = start;
const app = createApp(db, { now: () => now });

describe("session", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    now = start;
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("logs in with the signup password", async () => {
    await signup();

    const response = await login({ email: "ada@example.com", password: "password-ada" });
    const body = (await response.json()) as {
      user: { id: string; email: string; name: string };
      token: string;
    };

    expect(response.status).toBe(200);
    expect(body.user.email).toBe("ada@example.com");
    expect(body.user.name).toBe("Ada");
    expect(body.token).toEqual(expect.any(String));

    const me = await app.request("/api/me", {
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ user: body.user });

    const rows = await db.select().from(sessions);
    expect(JSON.stringify(rows)).not.toContain(body.token);
    expect(rows.some((row) => row.tokenHash === body.token)).toBe(false);
  });

  it("uses one failure for an unknown email and a wrong password", async () => {
    await signup();

    const unknown = await login({ email: "missing@example.com", password: "password-ada" });
    const wrong = await login({ email: "ada@example.com", password: "wrong-password" });
    const unknownBody = await unknown.json();
    const wrongBody = await wrong.json();

    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(unknown.status);
    expect(wrongBody).toEqual(unknownBody);
    expect(unknownBody).toEqual({
      error: { code: "UNAUTHORIZED", message: "Email or password is wrong." },
    });
  });

  it("logs out and rejects the old token", async () => {
    const token = await loginToken();

    const response = await app.request("/api/logout", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");

    const me = await app.request("/api/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.status).toBe(401);
    expect(await me.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a missing header, a bare bearer, and an unknown token", async () => {
    const cases = [
      {},
      { authorization: "Bearer" },
      { authorization: "Bearer not-a-real-token" },
    ];

    for (const headers of cases) {
      const response = await app.request("/api/me", { headers });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
    }
  });

  it("rejects a session once now is past its expiry", async () => {
    const token = await loginToken();

    now = new Date(start.getTime() + sessionMs + 1);

    const response = await app.request("/api/me", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });
});

function signup() {
  return app.request("/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", password: "password-ada", name: "Ada" }),
  });
}

function login(body: { email: string; password: string }) {
  return app.request("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function loginToken() {
  await signup();
  const response = await login({ email: "ada@example.com", password: "password-ada" });
  const body = (await response.json()) as { token: string };
  return body.token;
}
