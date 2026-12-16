import type { Hono } from "hono";
import { loginSchema, signupSchema } from "../accounts/schema";
import { logIn } from "../accounts/login";
import { signUp } from "../accounts/signup";
import { deleteSession, userForBearer } from "../auth/session";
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

  app.post("/api/login", async (c) => {
    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json(errorBody("VALIDATION", "Enter an email and password."), 400);
    }

    const parsed = loginSchema.safeParse(payload);
    if (!parsed.success) {
      return c.json(errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Check the login form."), 400);
    }

    const result = await logIn(db, parsed.data, options.now());
    return c.json(result.body, result.status);
  });

  app.post("/api/logout", async (c) => {
    const deleted = await deleteSession(db, c.req.header("authorization"), options.now());
    if (!deleted) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    return c.body(null, 204);
  });

  app.get("/api/me", async (c) => {
    const user = await userForBearer(db, c.req.header("authorization"), options.now());
    if (!user) {
      return c.json(errorBody("UNAUTHORIZED", "Sign in to continue."), 401);
    }
    return c.json({ user });
  });
}
