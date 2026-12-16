import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { memberships, teams } from "../db/schema";
import type { MembershipRole } from "./role";

export async function membershipFor(db: AppDatabase, userId: string, teamId: string) {
  const [membership] = await db
    .select({ role: memberships.role, personal: teams.personal })
    .from(memberships)
    .innerJoin(teams, eq(memberships.teamId, teams.id))
    .where(and(eq(memberships.userId, userId), eq(memberships.teamId, teamId)))
    .limit(1);
  if (!membership) {
    return null;
  }
  return membership as { role: MembershipRole; personal: boolean };
}
