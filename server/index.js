import { config } from "dotenv";
import express from "express";

config({ path: ".env.local" });
config();

const [{ default: healthHandler }, { apiHandler }, { supabaseApiHandler }, { agentApiHandler }, { billingApiHandler }, { createServer: createViteServer }] = await Promise.all([
  import("../api/health.js"),
  import("./api-handler.js"),
  import("./supabase-api-handler.js"),
  import("./agent-api-handler.js"),
  import("./billing-api-handler.js"),
  import("vite")
]);

const app = express();
app.disable("x-powered-by");
app.use("/api/billing/webhook", express.raw({ type: "application/json", limit: "64kb", verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
app.use(express.json({ limit: "256kb" }));
app.use("/api/composio", apiHandler);
app.use("/api/supabase", supabaseApiHandler);
app.use("/api/agent", agentApiHandler);
app.use("/api/billing", billingApiHandler);
app.get("/api/health", healthHandler);

const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
app.use(vite.middlewares);

const port = Number(process.env.PORT || 4173);
app.listen(port, "127.0.0.1", () => console.log(`MythMind ready at http://127.0.0.1:${port}`));