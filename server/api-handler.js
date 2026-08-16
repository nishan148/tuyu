import { disconnectAccount, githubConnection, initiateConnection, listCatalog, listConnectedApps, listGithubRepositories, publishGithubProject, resolveChatTools, testConnection } from "./composio-service.js";
import { accessTokenFromRequest, authenticateRequest, userClientFromToken } from "./auth-service.js";

const send = (res, status, payload) => res.status(status).json(payload);
const headerValue = (req, name) => {
  const target = name.toLowerCase();
  const key = Object.keys(req.headers || {}).find((candidate) => candidate.toLowerCase() === target);
  return key ? req.headers[key] : req.get?.(name);
};
const firstHeaderValue = (value) => String(value || "").split(",", 1)[0].trim();
const requestOrigin = (req) => {
  const protocol = firstHeaderValue(headerValue(req, "x-forwarded-proto") || req.protocol || "http").toLowerCase();
  const host = firstHeaderValue(headerValue(req, "x-forwarded-host") || headerValue(req, "host") || "localhost");
  if (!/^(?:http|https)$/.test(protocol) || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) {
    throw Object.assign(new Error("The integration callback origin is invalid."), { statusCode: 400 });
  }
  return `${protocol}://${host}`;
};
const normalizeRequestPath = (value) => {
  if (Array.isArray(value)) value = value[0];
  if (typeof value !== "string" || !value.trim()) return "";
  const path = value.trim().split("?", 1)[0];
  return path.startsWith("/") ? path : `/${path}`;
};

const endpointPathFromQuery = (req) => req.query?.composio_path
  || req.query?.composioPath
  || req.query?.path;

export const requestPath = (req) => {
  const forwarded = normalizeRequestPath(headerValue(req, "x-composio-path"))
    || normalizeRequestPath(endpointPathFromQuery(req))
    || normalizeRequestPath(req.body?.composioPath);
  if (forwarded) return forwarded;
  const requestUrl = req.path && req.path !== "/" ? req.path : req.originalUrl || req.url || "/";
  const pathname = new URL(requestUrl, "http://localhost").pathname;
  const normalized = pathname
    .replace(/^\/api\/composio(?=\/|$)/, "")
    .replace(/^\/\.netlify\/functions\/composio(?=\/|$)/, "");
  return normalized || "/";
};

export async function apiHandler(req, res) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return send(res, 401, { error: "Sign in is required to manage integrations." });
    const workspaceId = headerValue(req, "x-workspace-id");
    if (!workspaceId) return send(res, 403, { error: "Join your workspace before using integrations." });
    const client = userClientFromToken(accessTokenFromRequest(req));
    const { data: allowed, error: permissionError } = await client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: "integrations" });
    if (permissionError || !allowed) return send(res, 403, { error: "You do not have permission to access integrations in this workspace." });
    const path = requestPath(req);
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
      const allowedOrigin = requestOrigin(req);
      const requestedCallback = new URL(callbackUrl || `${allowedOrigin}/integrations`, allowedOrigin);
      if (requestedCallback.origin !== allowedOrigin) return send(res, 400, { error: "Invalid callback origin." });
      return send(res, 200, await initiateConnection(user.id, toolkitSlug, requestedCallback.href));
    }
    if (req.method === "DELETE" && path.startsWith("/connections/")) return send(res, 200, await disconnectAccount(user.id, path.split("/")[2]));
    if (req.method === "POST" && /^\/connections\/[^/]+\/test$/.test(path)) return send(res, 200, await testConnection(user.id, path.split("/")[2]));
    if (req.method === "GET" && path === "/github/status") return send(res, 200, await githubConnection(user.id));
    if (req.method === "GET" && path === "/github/repositories") return send(res, 200, await listGithubRepositories(user.id));
    if (req.method === "POST" && path === "/github/publish") return send(res, 200, await publishGithubProject(user.id, req.body));
    if (req.method === "POST" && path === "/chat-tools") return send(res, 200, { match: await resolveChatTools(user.id, String(req.body?.prompt || "")) });
    return send(res, 404, { error: "Integration endpoint not found." });
  } catch (error) {
    console.error("Composio API error", error);
    return send(res, error.statusCode || 500, { error: error.message || "Integration request failed." });
  }
}