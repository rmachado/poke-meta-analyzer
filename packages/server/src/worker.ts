import { createApp } from "./app.js";
import type { AppEnv } from "./env.js";

const workerApp = createApp({ RUNTIME: "cloudflare-workers" });

const worker: ExportedHandler<AppEnv> = {
  fetch: workerApp.fetch,
};

export default worker;
