import type { Hono } from "hono";
import { userForBearer } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { errorBody } from "../http/error";
import { listTeams } from "../teams/list";

export function registerTeamRoutes(app: Hono, db: AppDatabase, options: { now: () => Date }) {
  app.get("/api/teams", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    return c.json({ teams: await listTeams(db, user.id) });
  });
}
