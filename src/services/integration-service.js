import { authService } from "./auth-service.js";
import { teamService } from "./team-service.js";

async function request(path, options = {}) {
  const session = await authService.session();
  if (!session?.access_token) throw new Error("Sign in to use integrations.");
  const response = await fetch(`/api/composio${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, "X-Workspace-Id": teamService.activeWorkspaceId() || "", ...options.headers }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Integration request failed.");
  return payload;
}

export const integrationService = Object.freeze({
  catalog({ search = "", page = 1, connectedOnly = false } = {}) {
    const query = new URLSearchParams({ search, page: String(page), limit: "24", connected: String(connectedOnly) });
    return request(`/catalog?${query}`);
  },
  connected() { return request("/connections"); },
  connect(toolkitSlug) { return request("/connect", { method: "POST", body: JSON.stringify({ toolkitSlug, callbackUrl: `${location.origin}/integrations?connection=returned` }) }); },
  disconnect(accountId) { return request(`/connections/${encodeURIComponent(accountId)}`, { method: "DELETE" }); },
  test(accountId) { return request(`/connections/${encodeURIComponent(accountId)}/test`, { method: "POST", body: "{}" }); },
  matchTools(prompt) { return request("/chat-tools", { method: "POST", body: JSON.stringify({ prompt }) }); }
});