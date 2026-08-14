import { agentApiHandler } from "../server/agent-api-handler.js";

export default function handler(req, res) {
  req.path = new URL(req.url, "http://localhost").pathname.replace(/^\/api\/agent/, "") || "/";
  return agentApiHandler(req, res);
}