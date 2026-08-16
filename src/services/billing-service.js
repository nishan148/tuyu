import { supabase } from "../lib/supabase.js";
import { authService } from "./auth-service.js";
import { teamService } from "./team-service.js";

const request = async (path, options = {}) => {
  const session = await authService.session();
  if (!session?.access_token) throw new Error("Sign in to manage billing.");
  const response = await fetch(`/api/billing${path}`, { ...options, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, "X-Workspace-Id": teamService.activeWorkspaceId() || "", ...options.headers } });
  const raw = await response.text();
  const payload = raw ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : {};
  if (!response.ok) throw new Error(payload.error || `Billing request failed (${response.status}). ${response.status === 404 ? "Deploy the /api/billing route and its rewrite." : "Check the server billing configuration."}`);
  return payload;
};

export const billingService = Object.freeze({
  async snapshot() {
    return request("/status");
  },
  async entitlements() {
    const { data, error } = await supabase.rpc("workspace_entitlement_snapshot", { target_workspace: teamService.activeWorkspaceId() });
    if (error) throw error;
    return data;
  },
  async studioEntitlement() {
    const { data, error } = await supabase.rpc("studio_project_entitlement", { target_workspace: teamService.activeWorkspaceId() });
    if (error) throw error;
    return data;
  },
  checkout(planId) { return request("/checkout", { method: "POST", body: JSON.stringify({ planId }) }); },
  portal() { return request("/portal", { method: "POST", body: "{}" }); }
});
