import { existsSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { applyMigrations } from "../src/db/apply-migrations";
import { createDatabase } from "../src/db/client";
import { users } from "../src/db/schema";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) {
  throw new Error("TEST_DATABASE_URL is required");
}

const { db, pool } = createDatabase(connectionString);
const app = createApp(db);

describe("signup", () => {
  beforeAll(async () => {
    await applyMigrations(connectionString);
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table notes, memberships, sessions, teams, users restart identity cascade`);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates an account and a session", async () => {
    const response = await signup({
      email: "Ada@Example.com",
      password: "password-ada",
      name: "Ada",
    });
    const body = (await response.json()) as {
      user: { id: string; email: string; name: string };
      token: string;
    };

    expect(response.status).toBe(201);
    expect(body.user.id).toEqual(expect.any(String));
    expect(body.user.email).toBe("ada@example.com");
    expect(body.user.name).toBe("Ada");
    expect(body.token).toEqual(expect.any(String));
    expect(hasSecretField(body)).toBe(false);

    const [stored] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, "ada@example.com"));
    expect(stored?.passwordHash).not.toBe("password-ada");

    const me = await app.request("/api/me", {
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ user: body.user });
  });

  it("rejects a duplicate email regardless of case", async () => {
    await signup({ email: "Ada@Example.com", password: "password-ada", name: "Ada" });

    const response = await signup({
      email: "ada@example.com",
      password: "password-ada",
      name: "Ada",
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "CONFLICT", message: "An account with that email already exists." },
    });
  });

  it("rejects a bad email, a short password, an empty name, and a long name", async () => {
    const cases = [
      { email: "not-an-email", password: "password-ada", name: "Ada" },
      { email: "ada@example.com", password: "1234567", name: "Ada" },
      { email: "ada@example.com", password: "password-ada", name: "" },
      { email: "ada@example.com", password: "password-ada", name: "a".repeat(81) },
    ];

    for (const input of cases) {
      const response = await signup(input);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "VALIDATION" } });
    }
  });
});

function signup(body: { email: string; password: string; name: string }) {
  return app.request("/api/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function hasSecretField(value: unknown): boolean {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasSecretField);
  }
  return Object.entries(value).some(
    ([key, child]) =>
      key === "password" || key === "passwordHash" || key === "hash" || hasSecretField(child),
  );
}
