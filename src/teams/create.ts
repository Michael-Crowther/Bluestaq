import type { AppDatabase } from "../db/client";
import { memberships, teams } from "../db/schema";
import type { TeamSummary } from "./list";

export async function createTeam(db: AppDatabase, userId: string, name: string): Promise<TeamSummary> {
  return db.transaction(async (tx) => {
    const [team] = await tx
      .insert(teams)
      .values({ name, personal: false })
      .returning({ id: teams.id, name: teams.name, personal: teams.personal });
    if (!team) {
      throw new Error("Create team did not return a team");
    }
    await tx.insert(memberships).values({
      teamId: team.id,
      userId,
      role: "owner",
    });
    return { ...team, role: "owner" };
  });
}
