import { createClient } from "@supabase/supabase-js";
import { MASTER_AGENT, SPECIALIST_AGENTS } from "./agent-catalog.js";

const publicUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const clientFor = (accessToken) => {
  if (!publicUrl || !publicKey || !accessToken) throw new Error("Supabase agent control is not configured on the server.");
  return createClient(publicUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
};

const stateMap = (rows) => new Map((rows || []).map((row) => [row.agent_id, row]));

const toAgent = (agent, row) => ({
  id: agent.id,
  name: agent.name,
  role: agent.role,
  description: agent.description,
  state: row?.state || "active",
  totalRuns: row?.total_runs || 0,
  successfulRuns: row?.successful_runs || 0,
  failedRuns: row?.failed_runs || 0,
  totalDurationMs: row?.total_duration_ms || 0,
  lastRunAt: row?.last_run_at || null
});

export async function getAgentControl(accessToken) {
  const supabase = clientFor(accessToken);
  const { error: ensureError } = await supabase.rpc("ensure_agent_states");
  if (ensureError) throw ensureError;
  const { data, error } = await supabase.from("agent_user_states").select("agent_id,state,total_runs,successful_runs,failed_runs,total_duration_ms,last_run_at");
  if (error) throw error;
  const states = stateMap(data);
  const agents = SPECIALIST_AGENTS.map((agent) => toAgent(agent, states.get(agent.id)));
  const lastRunAt = agents.reduce((latest, agent) => {
    if (!agent.lastRunAt) return latest;
    return !latest || new Date(agent.lastRunAt) > new Date(latest) ? agent.lastRunAt : latest;
  }, null);
  return {
    master: {
      ...toAgent(MASTER_AGENT, null),
      state: "active",
      totalRuns: agents.reduce((total, agent) => total + agent.totalRuns, 0),
      successfulRuns: agents.reduce((total, agent) => total + agent.successfulRuns, 0),
      failedRuns: agents.reduce((total, agent) => total + agent.failedRuns, 0),
      totalDurationMs: agents.reduce((total, agent) => total + agent.totalDurationMs, 0),
      lastRunAt
    },
    agents
  };
}

export async function setAgentState(accessToken, agentId, state) {
  const supabase = clientFor(accessToken);
  const { data, error } = await supabase.rpc("set_agent_state", { target_agent_id: agentId, requested_state: state });
  if (error) throw error;
  return data;
}

export async function recordAgentRun(accessToken, agentId, requestId, status, durationMs) {
  const supabase = clientFor(accessToken);
  const { data, error } = await supabase.rpc("record_agent_run", {
    target_agent_id: agentId,
    run_request_id: requestId,
    run_status: status,
    run_duration_ms: Math.round(durationMs)
  });
  if (error) console.error("Agent usage recording failed", error);
  return data;
}
