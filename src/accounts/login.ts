import { eq } from "drizzle-orm";
import { hashPassword, verifyPassword } from "../auth/password";
import { newSession, type PublicUser } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { sessions, users } from "../db/schema";
import { errorBody } from "../http/error";

export type LoginInput = {
  email: string;
  password: string;
};

const invalidLogin = errorBody("UNAUTHORIZED", "Email or password is wrong.");

type LoginResult =
  | { status: 200; body: { user: PublicUser; token: string } }
  | { status: 401; body: typeof invalidLogin };

let dummyHash: Promise<string> | undefined;

export async function logIn(db: AppDatabase, input: LoginInput, now: Date): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  const [account] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  dummyHash ??= hashPassword("dummy-password");
  const matches = await verifyPassword(input.password, account?.passwordHash ?? (await dummyHash));
  if (!account || !matches) {
    return { status: 401, body: invalidLogin };
  }

  const session = newSession(now);
  await db.insert(sessions).values({
    userId: account.id,
    tokenHash: session.tokenHash,
    expiresAt: session.expiresAt,
  });

  return {
    status: 200,
    body: {
      user: { id: account.id, email: account.email, name: account.name },
      token: session.token,
    },
  };
}
