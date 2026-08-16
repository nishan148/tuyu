import { supabase } from "../lib/supabase.js";

const ACTIVE_KEY = "mythmind.active-workspace.v1";
const LOCAL_KEY = "mythmind.teams.v1";
const memberPermissions = { chat: false, billing: false, agents: false, integrations: false, send_chat_messages: false, settings: false, invite: false, manage_members: false, manage_teams: false, manage_settings: false, view_usage: false };
const session = async () => (await supabase.auth.getSession()).data.session;
const missingSchema = (error) => ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"].includes(error?.code);
const activeId = () => localStorage.getItem(ACTIVE_KEY) || null;
const setLocalActive = (id) => id ? localStorage.setItem(ACTIVE_KEY, id) : localStorage.removeItem(ACTIVE_KEY);
const localState = () => {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{"workspaces":[],"invitations":[],"members":[],"teams":[]}'); }
  catch { return { workspaces: [], invitations: [], members: [], teams: [] }; }
};
const saveLocal = (state) => localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
const localOverview = (user) => {
  const state = localState(); const activeWorkspace = state.workspaces.find((item) => item.id === activeId()) || null;
  return { workspaces: state.workspaces, invitations: activeWorkspace ? [] : state.invitations, joinRequests: [], activeWorkspace, members: activeWorkspace ? state.members.filter((item) => item.workspace_id === activeWorkspace.id) : [], teams: activeWorkspace ? state.teams.filter((item) => item.workspace_id === activeWorkspace.id) : [], canManage: activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin", canCreateWorkspace: !activeWorkspace && !state.workspaces.length, user };
};

async function remoteOverview(user) {
  const bootstrap = await supabase.rpc("ensure_free_workspace");
  if (bootstrap.error && !missingSchema(bootstrap.error)) throw bootstrap.error;
  const [membershipResult, inviteResult, profileResult] = await Promise.all([
    supabase.from("workspace_members").select("workspace_id,role,permissions,joined_at,workspaces(id,name,slug,is_personal,created_at,organizations(id,name))").eq("user_id", user.id),
    supabase.from("workspace_invitations").select("id,workspace_id,email,role,status,expires_at,created_at,workspaces(name)").eq("status", "pending").order("created_at", { ascending: false }),
    supabase.from("profiles").select("active_workspace_id").eq("id", user.id).maybeSingle()
  ]);
  const error = membershipResult.error || inviteResult.error || profileResult.error;
  if (error) throw error;
  const workspaces = [...new Map(membershipResult.data.map((item) => [item.workspace_id, { ...item.workspaces, role: item.role, permissions: item.permissions || memberPermissions, joined_at: item.joined_at }])).values()];
  const selectedId = profileResult.data?.active_workspace_id || activeId();
  const activeWorkspace = workspaces.find((item) => item.id === selectedId) || workspaces[0] || null;
  if (activeWorkspace) setLocalActive(activeWorkspace.id); else setLocalActive(null);
  if (!activeWorkspace) return { workspaces, invitations: inviteResult.data, joinRequests: [], activeWorkspace: null, members: [], teams: [], canManage: false, canCreateWorkspace: false, user };
  const [membersResult, teamsResult, teamMembersResult] = await Promise.all([
    supabase.from("workspace_members").select("user_id,role,permissions,joined_at").eq("workspace_id", activeWorkspace.id).order("joined_at"),
    supabase.from("workspace_teams").select("id,workspace_id,name,description,permissions,created_at").eq("workspace_id", activeWorkspace.id).order("created_at"),
    supabase.from("workspace_team_members").select("team_id,user_id")
  ]);
  const detailError = membersResult.error || teamsResult.error || teamMembersResult.error;
  if (detailError) throw detailError;
  const ids = membersResult.data.map((item) => item.user_id);
  const profiles = ids.length ? await supabase.from("profiles").select("id,display_name,avatar_url").in("id", ids) : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const profileMap = new Map(profiles.data.map((item) => [item.id, item]));
  const teams = teamsResult.data.map((team) => ({ ...team, memberIds: teamMembersResult.data.filter((item) => item.team_id === team.id).map((item) => item.user_id) }));
  const memberTeams = new Map(); teamMembersResult.data.forEach(({ team_id, user_id }) => { const ids = memberTeams.get(user_id) || []; ids.push(team_id); memberTeams.set(user_id, ids); });
  const members = membersResult.data.map((item) => ({ ...item, name: profileMap.get(item.user_id)?.display_name || "Workspace member", avatar_url: profileMap.get(item.user_id)?.avatar_url || null, teamIds: memberTeams.get(item.user_id) || [], isYou: item.user_id === user.id }));
  const canManage = ["owner", "admin"].includes(activeWorkspace.role);
  let joinRequests = [];
  if (canManage) {
    const queue = await supabase.rpc("workspace_join_request_queue", { target_workspace: activeWorkspace.id });
    if (queue.error && !missingSchema(queue.error)) throw queue.error;
    joinRequests = queue.data || [];
  }
  return { workspaces, invitations: inviteResult.data, joinRequests, activeWorkspace, members, teams, canManage, canCreateWorkspace: false, user };
}

export const teamService = Object.freeze({
  activeWorkspaceId: activeId,
  async overview() { const current = await session(); if (!current?.user) return localOverview(null); return remoteOverview(current.user); },
  async createWorkspace(name) { const current = await session(); if (current?.user) { const { data, error } = await supabase.rpc("create_team_workspace", { workspace_name: name.trim() }); if (!error) { setLocalActive(data); return data; } if (!missingSchema(error)) throw error; } throw new Error("Free accounts receive an automatic personal workspace and cannot create additional workspaces. You can still join an invited workspace."); },
  async switchWorkspace(id) { const current = await session(); if (current?.user) { const { error } = await supabase.rpc("set_active_workspace", { target_workspace: id || null }); if (error && !missingSchema(error)) throw error; } setLocalActive(id); dispatchEvent(new CustomEvent("mythmind:workspace", { detail: { id } })); },
  async invite(workspaceId, email, role) { const current = await session(); if (current?.user) { const { data, error } = await supabase.rpc("invite_workspace_member", { target_workspace: workspaceId, target_email: email, requested_role: role }); if (!error) return data; if (!missingSchema(error)) throw error; } const state = localState(); const invitation = { id: crypto.randomUUID(), workspace_id: workspaceId, email, role, status: "pending", created_at: new Date().toISOString() }; state.invitations.unshift(invitation); saveLocal(state); return invitation; },
  async respond(id, response) { const current = await session(); if (current?.user) { const { error } = await supabase.rpc("respond_workspace_invitation", { invitation_id: id, response }); if (!error) return; if (!missingSchema(error)) throw error; } const state = localState(); state.invitations = state.invitations.filter((item) => item.id !== id); saveLocal(state); },
  async getJoinLink(workspaceId, rotate = false) { const { data, error } = await supabase.rpc("workspace_join_link", { target_workspace: workspaceId, rotate_token: rotate }); if (error) throw error; return data; },
  async resolveJoinLink(token) { const { data, error } = await supabase.rpc("resolve_workspace_join_link", { link_token: token }); if (error) throw error; return data; },
  async requestJoin(token) { const { data, error } = await supabase.rpc("request_workspace_join", { link_token: token }); if (error) throw error; return data; },
  async respondJoinRequest(id, response) { const { error } = await supabase.rpc("respond_workspace_join_request", { join_request_id: id, response }); if (error) throw error; },
  async updateMember(workspaceId, userId, role, permissions) { const { error } = await supabase.rpc("update_workspace_member", { target_workspace: workspaceId, target_user: userId, requested_role: role, requested_permissions: permissions }); if (error) throw error; },
  async removeMember(workspaceId, userId) { const { error } = await supabase.rpc("remove_workspace_member", { target_workspace: workspaceId, target_user: userId }); if (error) throw error; },
  async setMemberTeams(workspaceId, userId, teamIds) { const { error } = await supabase.rpc("set_workspace_member_teams", { target_workspace: workspaceId, target_user: userId, target_teams: teamIds }); if (error) throw error; },
  async createTeam(workspaceId, name, description, memberIds = [], permissions = {}) { const current = await session(); if (!current?.user) { const state = localState(); state.teams.push({ id: crypto.randomUUID(), workspace_id: workspaceId, name, description, memberIds, permissions }); saveLocal(state); return; } const { data: teamId, error } = await supabase.rpc("create_workspace_team", { target_workspace: workspaceId, team_name: name, team_description: description || "", team_permissions: permissions }); if (error) throw error; if (memberIds.length) { const result = await supabase.rpc("set_workspace_team_members", { target_team: teamId, target_members: memberIds }); if (result.error) throw result.error; } return teamId; },
  async updateTeam(teamId, name, description, memberIds, permissions) { const update = await supabase.rpc("update_workspace_team", { target_team: teamId, team_name: name, team_description: description || "", team_permissions: permissions }); if (update.error) throw update.error; const members = await supabase.rpc("set_workspace_team_members", { target_team: teamId, target_members: memberIds }); if (members.error) throw members.error; },
  async deleteTeam(teamId) { const { error } = await supabase.rpc("delete_workspace_team", { target_team: teamId }); if (error) throw error; },
  async hasPermission(workspaceId, permission) { if (!workspaceId) return true; const { data, error } = await supabase.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: permission }); if (error) throw error; return Boolean(data); },
  async access(permissionNames) { const overview = await this.overview(); const names = Array.isArray(permissionNames) ? permissionNames : [permissionNames]; if (!overview.user || !overview.activeWorkspace) return { allowed: true, workspace: overview.activeWorkspace, permissions: {} }; const permissions = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await this.hasPermission(overview.activeWorkspace.id, name)]))); return { allowed: Object.values(permissions).some(Boolean), workspace: overview.activeWorkspace, permissions }; },
  async subscribe(callback) { const current = await session(); if (!current?.user) return () => {}; const refresh = () => callback(); const channel = supabase.channel(`workspace-control:${current.user.id}`).on("postgres_changes", { event: "*", schema: "public", table: "workspace_members" }, refresh).on("postgres_changes", { event: "*", schema: "public", table: "workspace_invitations" }, refresh).on("postgres_changes", { event: "*", schema: "public", table: "workspace_join_requests" }, refresh).on("postgres_changes", { event: "*", schema: "public", table: "workspace_credit_wallets" }, refresh).subscribe(); return () => supabase.removeChannel(channel); }
});