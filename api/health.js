import { deploymentReadiness } from "../server/runtime-config.js";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed." });
  const readiness = deploymentReadiness();
  return res.status(readiness.ready ? 200 : 503).json({ service: "mythmind", ...readiness });
}