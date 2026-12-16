import type { Hono } from "hono";
import { userForBearer } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { errorBody } from "../http/error";
import { createTeam } from "../teams/create";
import { getTeam } from "../teams/get";
import { listTeams } from "../teams/list";
import { addMember, removeMember } from "../teams/members";
import { createTeamSchema, teamIdSchema } from "../teams/schema";

const notFound = errorBody("NOT_FOUND", "Not found.");

export function registerTeamRoutes(app: Hono, db: AppDatabase, options: { now: () => Date }) {
  app.post("/api/teams", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }

    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json(errorBody("VALIDATION", "Enter a team name."), 400);
    }

    const parsed = createTeamSchema.safeParse(payload);
    if (!parsed.success) {
      return c.json(errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Enter a team name."), 400);
    }

    const team = await createTeam(db, user.id, parsed.data.name);
    return c.json({ team }, 201);
  });

  app.get("/api/teams", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    return c.json({ teams: await listTeams(db, user.id) });
  });

  app.get("/api/teams/:teamId", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    const result = await getTeam(db, user.id, c.req.param("teamId"));
    if (!result) {
      return c.json(notFound, 404);
    }
    return c.json(result);
  });

  app.post("/api/teams/:teamId/members", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      payload = undefined;
    }

    const result = await addMember(db, user.id, c.req.param("teamId"), payload);
    return c.json(result.body, result.status);
  });

  app.delete("/api/teams/:teamId/members/:userId", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    const result = await removeMember(db, user.id, c.req.param("teamId"), c.req.param("userId"));
    if (result.status === 204) {
      return c.body(null, 204);
    }
    return c.json(result.body, result.status);
  });
}
