import { disconnectAccount, initiateConnection, listCatalog, listConnectedApps, resolveChatTools, testConnection } from "./composio-service.js";
import { accessTokenFromRequest, authenticateRequest, userClientFromToken } from "./auth-service.js";

const send = (res, status, payload) => res.status(status).json(payload);

export async function apiHandler(req, res) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return send(res, 401, { error: "Sign in is required to manage integrations." });
    const workspaceId = req.headers["x-workspace-id"];
    if (!workspaceId) return send(res, 403, { error: "Join your workspace before using integrations." });
    const client = userClientFromToken(accessTokenFromRequest(req));
    const { data: allowed, error: permissionError } = await client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: "integrations" });
    if (permissionError || !allowed) return send(res, 403, { error: "You do not have permission to access integrations in this workspace." });
    const path = req.path || new URL(req.url, "http://localhost").pathname.replace(/^\/api\/composio/, "") || "/";
    if (req.method === "GET" && path === "/catalog") {
      const result = await listCatalog(user.id, String(req.query?.search || ""), {
        page: req.query?.page,
        limit: req.query?.limit,
        connectedOnly: req.query?.connected === "true"
      });
      return send(res, 200, result);
    }
    if (req.method === "GET" && path === "/connections") return send(res, 200, { apps: await listConnectedApps(user.id) });
    if (req.method === "POST" && path === "/connect") {
      const { toolkitSlug, callbackUrl } = req.body || {};
      if (!/^[a-z0-9_-]{2,80}$/.test(toolkitSlug || "")) return send(res, 400, { error: "A valid toolkit is required." });
      const allowedOrigin = `${req.protocol || "http"}://${req.get?.("host") || "localhost"}`;
      const requestedCallback = new URL(callbackUrl || `${allowedOrigin}/integrations`, allowedOrigin);
      if (requestedCallback.origin !== allowedOrigin) return send(res, 400, { error: "Invalid callback origin." });
      return send(res, 200, await initiateConnection(user.id, toolkitSlug, requestedCallback.href));
    }
    if (req.method === "DELETE" && path.startsWith("/connections/")) return send(res, 200, await disconnectAccount(user.id, path.split("/")[2]));
    if (req.method === "POST" && /^\/connections\/[^/]+\/test$/.test(path)) return send(res, 200, await testConnection(user.id, path.split("/")[2]));
    if (req.method === "POST" && path === "/chat-tools") return send(res, 200, { match: await resolveChatTools(user.id, String(req.body?.prompt || "")) });
    return send(res, 404, { error: "Integration endpoint not found." });
  } catch (error) {
    console.error("Composio API error", error);
    return send(res, error.statusCode || 500, { error: error.message || "Integration request failed." });
  }
}