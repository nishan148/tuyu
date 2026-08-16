import { authService } from "./auth-service.js";
import { teamService } from "./team-service.js";

async function request(path, options = {}) {
  const session = await authService.session();
  if (!session?.access_token) throw new Error("Sign in to use integrations.");
  let workspaceId = teamService.activeWorkspaceId();
  if (!workspaceId) {
    try {
      const overview = await teamService.overview();
      workspaceId = overview.activeWorkspace?.id || teamService.activeWorkspaceId();
    } catch (error) {
      throw new Error(error.message || "Choose a workspace before using integrations.");
    }
  }
  if (!workspaceId) throw new Error("Choose a workspace before using integrations.");
  const [endpointPath, queryString = ""] = path.split("?", 2);
  const query = new URLSearchParams(queryString);
  // Keep the function URL stable across Vercel, Netlify, and local Express.
  // The operation path travels as data instead of relying on provider-specific rewrites.
  query.set("composio_path", endpointPath);
  const suffix = query.toString() ? `?${query}` : "";
  const response = await fetch(`/api/composio${suffix}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, "X-Workspace-Id": workspaceId, "X-Composio-Path": endpointPath, ...options.headers }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Integration request failed.");
  return payload;
}

async function supabaseRequest(path, options = {}) {
  const session = await authService.session();
  if (!session?.access_token) throw new Error("Sign in to use a Supabase backend.");
  let workspaceId = teamService.activeWorkspaceId();
  if (!workspaceId) workspaceId = (await teamService.overview()).activeWorkspace?.id || teamService.activeWorkspaceId();
  if (!workspaceId) throw new Error("Choose a workspace before using a Supabase backend.");
  const [endpointPath, queryString = ""] = path.split("?", 2);
  const query = new URLSearchParams(queryString);
  query.set("supabase_path", endpointPath);
  const response = await fetch(`/api/supabase?${query}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, "X-Workspace-Id": workspaceId, "X-Supabase-Path": endpointPath, ...options.headers }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Supabase backend request failed.");
  return payload;
}

export const integrationService = Object.freeze({
  catalog({ search = "", page = 1, connectedOnly = false } = {}) {
    const query = new URLSearchParams({ search, page: String(page), limit: "24", connected: String(connectedOnly) });
    return request(`/catalog?${query}`);
  },
  connected() { return request("/connections"); },
  connect(toolkitSlug, callbackUrl = `${location.origin}/integrations?connection=returned`) { return request("/connect", { method: "POST", body: JSON.stringify({ toolkitSlug, callbackUrl }) }); },
  disconnect(accountId) { return request(`/connections/${encodeURIComponent(accountId)}`, { method: "DELETE" }); },
  test(accountId) { return request(`/connections/${encodeURIComponent(accountId)}/test`, { method: "POST", body: "{}" }); },
  githubStatus() { return request("/github/status"); },
  githubRepositories() { return request("/github/repositories"); },
  githubPublish(payload) { return request("/github/publish", { method: "POST", body: JSON.stringify(payload) }); },
  supabaseConnect(returnTo = `${location.pathname}${location.search}`) { return supabaseRequest("/connect", { method: "POST", body: JSON.stringify({ returnTo }) }); },
  supabaseStatus() { return supabaseRequest("/status"); },
  supabaseProjects() { return supabaseRequest("/projects"); },
  supabaseOrganizations() { return supabaseRequest("/organizations"); },
  supabaseCreateProject(payload) { return supabaseRequest("/projects", { method: "POST", body: JSON.stringify(payload) }); },
  supabaseProject(projectRef) { return supabaseRequest("/project", { method: "POST", body: JSON.stringify({ projectRef }) }); },
  supabaseApplyMigration(payload) { return supabaseRequest("/migrations", { method: "POST", body: JSON.stringify(payload) }); },
  matchTools(prompt) { return request("/chat-tools", { method: "POST", body: JSON.stringify({ prompt }) }); }
});