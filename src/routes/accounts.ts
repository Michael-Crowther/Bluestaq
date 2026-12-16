import type { Hono } from "hono";
import { signupSchema } from "../accounts/schema";
import { signUp } from "../accounts/signup";
import { userForBearer } from "../auth/session";
import type { AppDatabase } from "../db/client";
import { errorBody } from "../http/error";

export function registerAccountRoutes(
  app: Hono,
  db: AppDatabase,
  options: { now: () => Date },
) {
  app.post("/api/signup", async (c) => {
    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json(errorBody("VALIDATION", "Enter an email, password, and name."), 400);
    }

    const parsed = signupSchema.safeParse(payload);
    if (!parsed.success) {
      return c.json(errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Check the signup form."), 400);
    }

    const result = await signUp(db, parsed.data, options.now());
    return c.json(result.body, result.status);
  });

  app.get("/api/me", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    return c.json({ user });
  });
}
