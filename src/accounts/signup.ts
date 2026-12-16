import { eq } from "drizzle-orm";
import { hashPassword } from "../auth/password";
import { newSession, type PublicUser } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { memberships, sessions, teams, users } from "../db/schema";
import { errorBody } from "../http/error";

export type SignupInput = {
  email: string;
  password: string;
  name: string;
};

type SignupResult =
  | { status: 201; body: { user: PublicUser; token: string } }
  | { status: 409; body: ReturnType<typeof errorBody> };

export async function signUp(db: AppDatabase, input: SignupInput, now: Date): Promise<SignupResult> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    return conflict();
  }

  const passwordHash = await hashPassword(input.password);
  const session = newSession(now);

  try {
    const user = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ email, name, passwordHash })
        .returning({ id: users.id, email: users.email, name: users.name });
      if (!created) {
        throw new Error("Signup did not return a user");
      }
      await tx.insert(sessions).values({
        userId: created.id,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
      });
      const [team] = await tx
        .insert(teams)
        .values({ name, personal: true })
        .returning({ id: teams.id });
      if (!team) {
        throw new Error("Signup did not return a team");
      }
      await tx.insert(memberships).values({
        teamId: team.id,
        userId: created.id,
        role: "owner",
      });
      return created;
    });
    return { status: 201, body: { user, token: session.token } };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return conflict();
    }
    throw error;
  }
}

function conflict(): SignupResult {
  return {
    status: 409,
    body: errorBody("CONFLICT", "An account with that email already exists."),
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  if ("code" in error && error.code === "23505") {
    return true;
  }
  if ("cause" in error) {
    return isUniqueViolation(error.cause);
  }
  return false;
}
