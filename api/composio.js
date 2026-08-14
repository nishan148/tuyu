import { apiHandler } from "../server/api-handler.js";

export default function handler(req, res) {
  req.path = new URL(req.url, "http://localhost").pathname.replace(/^\/api\/composio/, "") || "/";
  return apiHandler(req, res);
}