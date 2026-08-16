import { accessTokenFromRequest, authenticateRequest, userClientFromToken } from "./auth-service.js";
import { runAgent } from "./agent-service.js";
import { getAgentControl, setAgentState } from "./agent-control-service.js";

const send = (res, status, payload) => res.status(status).json(payload);
const WINDOW_MS = 10 * 60_000;
const MAX_REQUESTS = 20;
const requestWindows = new Map();

const requestPath = (req) => req.path || new URL(req.url, "http://localhost").pathname.replace(/^\/api\/agent/, "") || "/";

function enforceRateLimit(userId) {
  const now = Date.now();
  const current = requestWindows.get(userId);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestWindows.set(userId, { startedAt: now, count: 1 });
    return;
  }
  current.count += 1;
  if (current.count > MAX_REQUESTS) {
    const error = new Error("Chat request limit reached. Try again in a few minutes.");
    error.statusCode = 429;
    throw error;
  }
}

export async function agentApiHandler(req, res) {
  try {
    const path = requestPath(req);
    if (!((req.method === "POST" && ["/", "/chat"].includes(path)) || (["GET", "PATCH"].includes(req.method) && path === "/control"))) return send(res, 404, { error: "Agent endpoint not found." });
    const user = await authenticateRequest(req);
    if (!user) return send(res, 401, { error: "Sign in is required to use chat." });
    const accessToken = accessTokenFromRequest(req);
    const client = userClientFromToken(accessToken);
    const workspaceId = req.body?.workspaceId || req.query?.workspaceId;
    if (!workspaceId) return send(res, 403, { error: "Join your workspace before using agents." });
    const permission = req.method === "POST" ? "send_chat_messages" : "agents";
    const { data: allowed, error: permissionError } = await client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: permission });
    if (permissionError || !allowed) return send(res, 403, { error: `You do not have permission to access ${permission === "agents" ? "agents" : "chat"} in this workspace.` });
    if (req.method === "GET") return send(res, 200, await getAgentControl(accessToken));
    if (req.method === "PATCH") {
      const { agentId, state } = req.body || {};
      await setAgentState(accessToken, String(agentId || ""), String(state || ""));
      return send(res, 200, await getAgentControl(accessToken));
    }
    enforceRateLimit(user.id);
    const { prompt, history, artifact, studioBackend } = req.body || {};
    const { data: allowIntegrations } = await client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: "integrations" });
    const requestedBackend = Boolean(artifact && studioBackend?.provider === "supabase" && studioBackend?.projectRef);
    if (requestedBackend && !allowIntegrations) return send(res, 403, { error: "You do not have permission to use an external backend in this workspace." });
    const backend = requestedBackend
      ? await import("./supabase-management-service.js").then(({ resolveSupabaseProject }) => resolveSupabaseProject(user.id, workspaceId, studioBackend.projectRef))
      : null;
    return send(res, 200, await runAgent({ userId: user.id, accessToken, prompt, history, artifact: artifact ? { ...artifact, backend } : artifact, allowIntegrations: Boolean(allowIntegrations) }));
  } catch (error) {
    console.error("Agent API error", error);
    return send(res, error.statusCode || 500, { error: error.message || "The agent request failed." });
  }
}