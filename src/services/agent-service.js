import { authService } from "./auth-service.js";
import { teamService } from "./team-service.js";

export const agentService = Object.freeze({
  async control() {
    return request(`/control?workspaceId=${encodeURIComponent(teamService.activeWorkspaceId() || "")}`, { method: "GET" });
  },
  async setState(agentId, state) {
    return request("/control", { method: "PATCH", body: JSON.stringify({ agentId, state, workspaceId: teamService.activeWorkspaceId() }) });
  },
  async chat({ prompt, history, artifact = null, studioBackend = null }) {
    return request("/chat", {
      method: "POST",
      body: JSON.stringify({
        prompt: String(prompt).slice(0, 8000),
        workspaceId: teamService.activeWorkspaceId(),
        artifact,
        studioBackend,
        history: (history || []).slice(-10).map((message) => ({ role: message.role, content: String(message.content || "").slice(0, 4000) }))
      })
    });
  }
});

async function request(path, options) {
  const session = await authService.session();
  if (!session?.access_token) throw new Error("Sign in to use Wynsa and its agents.");
  const response = await fetch(`/api/agent${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "The agent request failed.");
  return payload;
}