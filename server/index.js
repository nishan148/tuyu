import { config } from "dotenv";
import express from "express";

config({ path: ".env.local" });
config();

const [{ apiHandler }, { agentApiHandler }, { billingApiHandler }, { createServer: createViteServer }] = await Promise.all([
  import("./api-handler.js"),
  import("./agent-api-handler.js"),
  import("./billing-api-handler.js"),
  import("vite")
]);

const app = express();
app.disable("x-powered-by");
app.use("/api/billing/webhook", express.raw({ type: "application/json", limit: "64kb", verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
app.use(express.json({ limit: "64kb" }));
app.use("/api/composio", apiHandler);
app.use("/api/agent", agentApiHandler);
app.use("/api/billing", billingApiHandler);

const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
app.use(vite.middlewares);

const port = Number(process.env.PORT || 4173);
app.listen(port, "127.0.0.1", () => console.log(`MythMind ready at http://127.0.0.1:${port}`));