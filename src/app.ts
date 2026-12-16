import { Hono } from "hono";
import type { AppDatabase } from "./db/client";
import { errorBody } from "./http/error";
import { registerAccountRoutes } from "./routes/accounts";
import { registerNoteRoutes } from "./routes/notes";
import { registerTeamRoutes } from "./routes/teams";

export type AppOptions = {
  now?: () => Date;
};

export function createApp(db?: AppDatabase, options: AppOptions = {}) {
  const app = new Hono();
  const now = () => options.now?.() ?? new Date();

  app.get("/health", (c) => c.json({ ok: true }));

  if (db) {
    registerAccountRoutes(app, db, { now });
    registerTeamRoutes(app, db, { now });
    registerNoteRoutes(app, db, { now });
  }

  app.notFound((c) => c.json(errorBody("NOT_FOUND", "Not found."), 404));

  return app;
}
