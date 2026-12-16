import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { memberships, teams, users } from "../db/schema";
import { errorBody } from "../http/error";
import type { TeamMember } from "./get";
import { memberEmailSchema, uuidSchema } from "./schema";

const notFound = errorBody("NOT_FOUND", "Not found.");
const forbidden = errorBody("FORBIDDEN", "Only an owner can change members.");
const needsOwner = errorBody("CONFLICT", "A team needs an owner.");

type MemberError = { status: 403 | 404 | 409; body: ReturnType<typeof errorBody> };

type AddResult = { status: 201; body: { member: TeamMember } } | MemberError | { status: 400; body: ReturnType<typeof errorBody> };

export async function addMember(
  db: AppDatabase,
  actorId: string,
  teamId: string,
  payload: unknown,
): Promise<AddResult> {
  const actor = await actorMembership(db, actorId, teamId);
  if (!actor) {
    return { status: 404, body: notFound };
  }
  if (actor.role !== "owner") {
    return { status: 403, body: forbidden };
  }
  if (actor.personal) {
    return { status: 409, body: errorBody("CONFLICT", "Create a team to share notes.") };
  }

  const parsed = memberEmailSchema.safeParse(payload);
  if (!parsed.success) {
    return { status: 400, body: errorBody("VALIDATION", "Enter an email.") };
  }

  const [account] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);
  if (!account) {
    return { status: 404, body: errorBody("NOT_FOUND", "No account with that email.") };
  }

  const [existing] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.teamId, teamId), eq(memberships.userId, account.id)))
    .limit(1);
  if (existing) {
    return { status: 409, body: errorBody("CONFLICT", "That person is already on the team.") };
  }

  try {
    await db.insert(memberships).values({
      teamId,
      userId: account.id,
      role: "member",
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { status: 409, body: errorBody("CONFLICT", "That person is already on the team.") };
    }
    throw error;
  }

  return {
    status: 201,
    body: {
      member: {
        userId: account.id,
        name: account.name,
        email: account.email,
        role: "member",
      },
    },
  };
}

type RemoveResult = { status: 204 } | MemberError;

export async function removeMember(
  db: AppDatabase,
  actorId: string,
  teamId: string,
  targetUserId: string,
): Promise<RemoveResult> {
  const actor = await actorMembership(db, actorId, teamId);
  if (!actor) {
    return { status: 404, body: notFound };
  }
  if (actor.role !== "owner") {
    return { status: 403, body: forbidden };
  }
  if (!uuidSchema.safeParse(targetUserId).success) {
    return { status: 404, body: notFound };
  }

  const [target] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.teamId, teamId), eq(memberships.userId, targetUserId)))
    .limit(1);
  if (!target) {
    return { status: 404, body: notFound };
  }
  if (target.role === "owner") {
    const owners = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.teamId, teamId), eq(memberships.role, "owner")));
    if (owners.length <= 1) {
      return { status: 409, body: needsOwner };
    }
  }

  await db
    .delete(memberships)
    .where(and(eq(memberships.teamId, teamId), eq(memberships.userId, targetUserId)));
  return { status: 204 };
}

async function actorMembership(db: AppDatabase, actorId: string, teamId: string) {
  const [actor] = await db
    .select({ role: memberships.role, personal: teams.personal })
    .from(memberships)
    .innerJoin(teams, eq(memberships.teamId, teams.id))
    .where(and(eq(memberships.userId, actorId), eq(memberships.teamId, teamId)))
    .limit(1);
  return actor ?? null;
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
