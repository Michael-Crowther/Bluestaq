import { and, eq } from "drizzle-orm";
import { signUp } from "../accounts/signup";
import type { AppDatabase } from "./client";
import { memberships, notes, teams, users } from "./schema";
import { createNote } from "../notes/create";
import { createTeam } from "../teams/create";
import { addMember } from "../teams/members";

export const seedAccounts = {
  ada: {
    email: "ada@example.com",
    password: "password-ada",
    name: "Ada",
  },
  grace: {
    email: "grace@example.com",
    password: "password-grace",
    name: "Grace",
  },
} as const;

export const seedNotes = {
  personal: {
    title: "Ada's notebook",
    body: "Notes that stay on Ada's personal team.",
  },
  platform: {
    title: "Platform notes",
    body: "Notes shared with Platform.",
  },
} as const;

const platformName = "Platform";

export async function seedDatabase(db: AppDatabase, now = new Date()) {
  const ada = await ensureUser(db, seedAccounts.ada, now);
  await ensureUser(db, seedAccounts.grace, now);
  const platformId = await ensurePlatform(db, ada.id);
  await ensureMembership(db, ada.id, platformId, seedAccounts.grace.email);
  await ensureNote(db, ada.id, ada.personalTeamId, seedNotes.personal);
  await ensureNote(db, ada.id, platformId, seedNotes.platform);
}

async function ensureUser(
  db: AppDatabase,
  account: { email: string; password: string; name: string },
  now: Date,
) {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, account.email))
    .limit(1);
  const userId = existing?.id ?? (await createUser(db, account, now));
  const personalTeamId = await personalTeam(db, userId);
  return { id: userId, personalTeamId };
}

async function createUser(
  db: AppDatabase,
  account: { email: string; password: string; name: string },
  now: Date,
) {
  const result = await signUp(db, account, now);
  if (result.status !== 201) {
    throw new Error(`Could not seed ${account.email}`);
  }
  return result.body.user.id;
}

async function personalTeam(db: AppDatabase, userId: string) {
  const [team] = await db
    .select({ id: teams.id })
    .from(memberships)
    .innerJoin(teams, eq(memberships.teamId, teams.id))
    .where(and(eq(memberships.userId, userId), eq(teams.personal, true)))
    .limit(1);
  if (!team) {
    throw new Error("Seed user is missing a personal team");
  }
  return team.id;
}

async function ensurePlatform(db: AppDatabase, ownerId: string) {
  const [existing] = await db
    .select({ id: teams.id })
    .from(teams)
    .innerJoin(memberships, eq(memberships.teamId, teams.id))
    .where(
      and(
        eq(teams.name, platformName),
        eq(teams.personal, false),
        eq(memberships.userId, ownerId),
        eq(memberships.role, "owner"),
      ),
    )
    .limit(1);
  if (existing) {
    return existing.id;
  }
  const created = await createTeam(db, ownerId, platformName);
  return created.id;
}

async function ensureMembership(db: AppDatabase, ownerId: string, teamId: string, email: string) {
  const [member] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (!member) {
    throw new Error(`Seed member ${email} is missing`);
  }
  const [existing] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.teamId, teamId), eq(memberships.userId, member.id)))
    .limit(1);
  if (existing) {
    return;
  }
  const result = await addMember(db, ownerId, teamId, { email });
  if (result.status !== 201) {
    throw new Error(`Could not add ${email} to Platform`);
  }
}

async function ensureNote(
  db: AppDatabase,
  authorId: string,
  teamId: string,
  note: { title: string; body: string },
) {
  const [existing] = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.teamId, teamId), eq(notes.title, note.title)))
    .limit(1);
  if (existing) {
    return;
  }
  const result = await createNote(db, authorId, teamId, note);
  if (result.status !== 201) {
    throw new Error(`Could not seed note ${note.title}`);
  }
}
