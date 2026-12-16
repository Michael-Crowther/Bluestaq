import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { sessions, users } from "../db/schema";

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export type PublicUser = {
  id: string;
  email: string;
  name: string;
};

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSession(now: Date) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + SESSION_MS),
  };
}

export function bearerToken(header: string | undefined): string | null {
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return null;
  }
  return token;
}

export async function deleteSession(
  db: AppDatabase,
  header: string | undefined,
  now: Date,
): Promise<boolean> {
  const token = bearerToken(header);
  if (!token) {
    return false;
  }
  const deleted = await db
    .delete(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)))
    .returning({ id: sessions.id });
  return deleted.length > 0;
}

export async function userForBearer(
  db: AppDatabase,
  header: string | undefined,
  now: Date,
): Promise<PublicUser | null> {
  const token = bearerToken(header);
  if (!token) {
    return null;
  }
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)))
    .limit(1);
  return row ?? null;
}
