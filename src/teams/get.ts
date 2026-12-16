import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { memberships, teams, users } from "../db/schema";
import type { TeamSummary } from "./list";
import { membershipRole, type MembershipRole } from "./role";

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: MembershipRole;
};

export async function getTeam(
  db: AppDatabase,
  userId: string,
  teamId: string,
): Promise<{ team: TeamSummary; members: TeamMember[] } | null> {
  const [membership] = await db
    .select({
      id: teams.id,
      name: teams.name,
      personal: teams.personal,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(teams, eq(memberships.teamId, teams.id))
    .where(and(eq(memberships.userId, userId), eq(teams.id, teamId)))
    .limit(1);

  if (!membership) {
    return null;
  }

  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.teamId, teamId));

  return {
    team: { ...membership, role: membershipRole(membership.role) },
    members: rows.map((row) => ({ ...row, role: membershipRole(row.role) })),
  };
}
