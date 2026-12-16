import type { Hono } from "hono";
import { userForBearer } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { errorBody } from "../http/error";
import { createNote } from "../notes/create";
import { findNote } from "../notes/find";
import { listNotes } from "../notes/list";
import { deleteNote } from "../notes/remove";
import { updateNote } from "../notes/update";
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

    const result = await listNotes(db, user.id, c.req.param("teamId"), {
      limit: c.req.query("limit"),
      q: c.req.query("q"),
    });
    return c.json(result.body, result.status);
  });

  app.get("/api/teams/:teamId/notes/:noteId", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    const note = await findNote(db, user.id, c.req.param("teamId"), c.req.param("noteId"));
    if (!note) {
      return c.json(notFound, 404);
    }
    return c.json({ note });
  });

  app.patch("/api/teams/:teamId/notes/:noteId", async (c) => {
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

    const result = await updateNote(
      db,
      user.id,
      c.req.param("teamId"),
      c.req.param("noteId"),
      payload,
      options.now(),
    );
    return c.json(result.body, result.status);
  });

  app.delete("/api/teams/:teamId/notes/:noteId", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    if (!teamIdSchema.safeParse(c.req.param("teamId")).success) {
      return c.json(notFound, 404);
    }

    const result = await deleteNote(db, user.id, c.req.param("teamId"), c.req.param("noteId"));
    if (result.status === 204) {
      return c.body(null, 204);
    }
    return c.json(result.body, result.status);
  });
}
