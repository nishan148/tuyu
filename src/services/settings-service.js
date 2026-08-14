import { supabase } from "../lib/supabase.js";
import { teamService } from "./team-service.js";

const LOCAL_KEY = "mythmind.settings.v1";
const DAY_CREDITS = 100;
const detectedTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const detectedCountry = () => (navigator.language.split("-")[1] || "Global").toUpperCase();
const localDay = (timezone = detectedTimezone()) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const defaults = () => ({
  profile: { name: "MythMind builder", email: "builder@mythmind.local", timezone: detectedTimezone(), country: detectedCountry(), role: "Builder" },
  plan: { id: "free", name: "Free", daily_credits: DAY_CREDITS, price: 0 },
  balance: DAY_CREDITS,
  grant_day: "",
  organizations: [],
  workspaces: [],
  knowledge: [
    { id: crypto.randomUUID(), name: "Product principles", type: "Document", status: "Ready", size: "18 KB" },
    { id: crypto.randomUUID(), name: "mythmind.app", type: "Website", status: "Synced", size: "24 pages" }
  ],
  usage: [],
  preferences: { product_updates: true, usage_alerts: true, reduced_motion: false }
});

const readLocal = () => {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}") }; }
  catch { return defaults(); }
};
const writeLocal = (state) => { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); return state; };
const claimLocal = (state) => {
  const day = localDay(state.profile.timezone);
  if (state.grant_day !== day) { state.balance = state.plan.daily_credits; state.grant_day = day; }
  return writeLocal(state);
};
const getSession = async () => (await supabase.auth.getSession()).data.session;
const optionalRows = async (promise) => {
  try { const result = await promise; return result.error ? [] : (result.data || []); }
  catch { return []; }
};

const localApi = {
  async overview(session) {
    const state = claimLocal(readLocal());
    if (session?.user) {
      state.profile.name = session.user.user_metadata?.display_name || state.profile.name;
      state.profile.email = session.user.email || state.profile.email;
      writeLocal(state);
    }
    return state;
  },
  async saveProfile(profile) { const state = readLocal(); state.profile = { ...state.profile, ...profile }; return claimLocal(writeLocal(state)); },
  async createOrganization(name) { const state = readLocal(); const item = { id: state.organizations[0]?.id || crypto.randomUUID(), name, role: "Owner", members: 1 }; state.organizations = [item]; writeLocal(state); return item; },
  async createWorkspace(name, organization, organizationId = null) { const state = readLocal(); if (state.workspaces.length) throw new Error("This account already belongs to a workspace."); const item = { id: crypto.randomUUID(), name, organization, organization_id: organizationId, projects: 0 }; state.workspaces = [item]; writeLocal(state); return item; },
  async addKnowledge(name, type = "Document") { const state = readLocal(); state.knowledge.unshift({ id: crypto.randomUUID(), name, type, status: "Processing", size: type === "Website" ? "Queued" : "—" }); writeLocal(state); return state.knowledge[0]; },
  async savePreferences(preferences) { const state = readLocal(); state.preferences = { ...state.preferences, ...preferences }; writeLocal(state); return state.preferences; },
};

const remoteOverview = async (session) => {
  const timezone = detectedTimezone();
  const workspace = (await teamService.overview()).activeWorkspace;
  const permissions = workspace ? Object.fromEntries(await Promise.all(["settings", "billing", "view_usage"].map(async (name) => [name, await teamService.hasPermission(workspace.id, name)]))) : { settings: true, billing: true, view_usage: true };
  const [profileResult, knowledge] = await Promise.all([
    supabase.from("profiles").select("display_name,timezone,country,role,preferences").eq("id", session.user.id).maybeSingle(),
    workspace && permissions.settings ? optionalRows(supabase.from("knowledge_sources").select("id,name,source_type,status,size_label").eq("workspace_id", workspace.id).order("created_at", { ascending: false })) : []
  ]);
  if (profileResult.error) throw profileResult.error;
  const profile = profileResult.data || {};
  return {
    profile: { name: profile.display_name || session.user.user_metadata?.display_name || "Builder", email: session.user.email || "", timezone: profile.timezone || timezone, country: profile.country || detectedCountry(), role: profile.role || "Builder" },
    plan: defaults().plan,
    balance: null,
    grant_day: null,
    organizations: workspace?.organizations ? [{ id: workspace.organizations.id, name: workspace.organizations.name, role: workspace.role }] : [],
    workspaces: workspace ? [{ id: workspace.id, name: workspace.name, slug: workspace.slug, organization: workspace.organizations?.name || "Workspace", projects: 0 }] : [],
    knowledge: knowledge.map((item) => ({ id: item.id, name: item.name, type: item.source_type, status: item.status, size: item.size_label })),
    usage: [],
    preferences: profile.preferences || defaults().preferences,
    permissions
  };
};

export const settingsService = Object.freeze({
  async getOverview() { const session = await getSession(); if (!session) return localApi.overview(session); return remoteOverview(session); },
  async saveProfile(profile) { const session = await getSession(); if (!session) return (await localApi.saveProfile(profile)).profile; const { data, error } = await supabase.from("profiles").upsert({ id: session.user.id, display_name: profile.name, timezone: profile.timezone, country: profile.country }).select("display_name,timezone,country").single(); if (error) throw error; return { name: data.display_name, email: session.user.email || "", timezone: data.timezone, country: data.country }; },
  async createOrganization(name) { return localApi.createOrganization(name); },
  async createWorkspace(name, organization, organizationId = null) { return localApi.createWorkspace(name, organization, organizationId); },
  async updateWorkspace({ workspaceId, name, slug, organizationName }) { const { error } = await supabase.rpc("update_workspace_identity", { target_workspace: workspaceId, workspace_name: name, workspace_slug: slug, organization_name: organizationName }); if (error) { if (error.message?.includes("WORKSPACE_URL_TAKEN")) throw new Error("That workspace URL is already in use."); throw error; } return { id: workspaceId, name, slug, organization: organizationName }; },
  async addKnowledge(name, type) { const session = await getSession(); if (!session) return localApi.addKnowledge(name, type); const workspaceId = teamService.activeWorkspaceId(); if (!workspaceId) throw new Error("Choose a workspace first."); const { data, error } = await supabase.from("knowledge_sources").insert({ workspace_id: workspaceId, name, source_type: type, status: "Processing" }).select().single(); if (error) throw error; return data; },
  async savePreferences(preferences) { const session = await getSession(); if (!session) return localApi.savePreferences(preferences); const { data, error } = await supabase.from("profiles").update({ preferences }).eq("id", session.user.id).select("preferences").single(); if (error) throw error; return data.preferences; },
  async listUsage() { const session = await getSession(); if (session) { const workspaceId = teamService.activeWorkspaceId(); if (workspaceId) { if (!await teamService.hasPermission(workspaceId, "view_usage")) return []; const { data, error } = await supabase.rpc("workspace_usage_rows", { target_workspace: workspaceId }); if (error) throw error; return data; } const { data, error } = await supabase.from("credit_usage").select("id,action,model,credits,created_at").order("created_at", { ascending: false }).limit(60); if (!error) return data; } try { return JSON.parse(localStorage.getItem("mythmind.credits.v1") || "{}").usage || []; } catch { return []; } }
});