import type { Hono } from "hono";
import { userForBearer } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { errorBody } from "../http/error";
import { createNote } from "../notes/create";
import { listNotes } from "../notes/list";
import { teamIdSchema } from "../teams/schema";

const notFound = errorBody("NOT_FOUND", "Not found.");

export function registerNoteRoutes(app: Hono, db: AppDatabase, options: { now: () => Date }) {
  app.post("/api/teams/:teamId/notes", async (c) => {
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

    const result = await createNote(db, user.id, c.req.param("teamId"), payload);
    return c.json(result.body, result.status);
  });

  app.get("/api/teams/:teamId/notes", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    const result = await listNotes(db, user.id, c.req.param("teamId"));
    return c.json(result.body, result.status);
  });
}
