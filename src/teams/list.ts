import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { memberships, teams } from "../db/schema";

export type TeamSummary = {
  id: string;
  name: string;
  personal: boolean;
  role: "owner" | "member";
};

export async function listTeams(db: AppDatabase, userId: string): Promise<TeamSummary[]> {
  const rows = await db
    .select({
      id: teams.id,
      name: teams.name,
      personal: teams.personal,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(teams, eq(memberships.teamId, teams.id))
    .where(eq(memberships.userId, userId));

  return rows.map((row) => ({
    ...row,
    role: membershipRole(row.role),
  }));
}

function membershipRole(role: string): TeamSummary["role"] {
  if (role === "owner" || role === "member") {
    return role;
  }
  throw new Error(`Unknown membership role: ${role}`);
}
