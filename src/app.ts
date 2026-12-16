import { Hono } from "hono";

export function createApp() {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  app.notFound((c) =>
    c.json({ error: { code: "NOT_FOUND", message: "Not found." } }, 404),
  );

  return app;
}
