import { serve } from "@hono/node-server";
import { createApp } from "./app";

const port = Number(process.env.PORT) || 8080;

serve(
  {
    fetch: createApp().fetch,
    hostname: "0.0.0.0",
    port,
  },
  () => {
    console.log(`API listening on http://localhost:${port}`);
  },
);
