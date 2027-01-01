import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

const parsedPort = Number.parseInt(process.env.PORT ?? "8145", 10);
const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8145;

const app = createApp({
  CORS_ORIGINS: process.env.CORS_ORIGINS,
  DEFAULT_REGULATION: process.env.DEFAULT_REGULATION,
  LABMAUS_API_TOKEN: process.env.LABMAUS_API_TOKEN,
  RUNTIME: "node",
});

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`Poke Meta Analyzer server listening on http://127.0.0.1:${info.port}`);
  },
);
