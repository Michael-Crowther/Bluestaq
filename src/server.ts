import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { databaseFromEnv } from "./db/client";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const { db } = databaseFromEnv();
const port = Number(process.env.PORT) || 8080;

serve(
  {
    fetch: createApp(db).fetch,
    hostname: "0.0.0.0",
    port,
  },
  () => {
    console.log(`API listening on http://localhost:${port}`);
  },
);
