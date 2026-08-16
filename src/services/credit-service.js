import { supabase } from "../lib/supabase.js";
import { teamService } from "./team-service.js";

const normalize = (data, authenticated = true) => ({
  authenticated,
  restricted: Boolean(data?.restricted),
  plan: data?.plan || "free",
  total: Number(data?.total || (data?.restricted ? 0 : 100)),
  remaining: Number(data?.remaining || 0),
  used: Number(data?.used || 0),
  nextGrantAt: data?.next_grant_at || null,
  creditInterval: data?.credit_interval || "daily",
  billingState: data?.billing_state || "active",
  graceEndsAt: data?.grace_ends_at || null
});

const sessionUser = async () => (await supabase.auth.getSession()).data.session?.user || null;
const allowanceFor = (plan) => plan === "pro" ? 2000 : 100;
const LOCAL_KEY = "mythmind.credits.v1";
const localDay = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const readLocal = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
    const state = { plan: "free", total: 100, remaining: 100, day: localDay(), usage: [], ...saved };
    if (state.day !== localDay()) return writeLocal({ plan: "free", total: 100, remaining: 100, day: localDay(), usage: [] });
    return state;
  } catch { return { plan: "free", total: 100, remaining: 100, day: localDay(), usage: [] }; }
};
const writeLocal = (state) => { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); return state; };
const localSummary = (authenticated = true) => { const state = readLocal(); return normalize({ ...state, used: state.total - state.remaining }, authenticated); };
const missingSchema = (error) => ["PGRST202", "PGRST205", "42P01", "42883"].includes(error?.code);

const legacySummary = async (user, timezone) => {
  const grant = await supabase.rpc("claim_daily_credits", { requested_timezone: timezone });
  if (grant.error) throw grant.error;
  const wallet = await supabase.from("credit_wallets").select("balance,plan_id,last_grant_day").eq("user_id", user.id).single();
  if (wallet.error) throw wallet.error;
  const total = allowanceFor(wallet.data.plan_id);
  return normalize({ plan: wallet.data.plan_id, total, remaining: wallet.data.balance, used: Math.max(0, total - wallet.data.balance) });
};

export class CreditError extends Error {
  constructor(message, code = "CREDIT_ERROR") { super(message); this.name = "CreditError"; this.code = code; }
}

export const creditService = Object.freeze({
  async getSummary() {
    const user = await sessionUser();
    if (!user) return { authenticated: false, plan: "free", total: 100, remaining: 0, used: 0, nextGrantAt: null };
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const workspaceId = teamService.activeWorkspaceId();
    const { data, error } = workspaceId ? await supabase.rpc("workspace_credit_snapshot", { target_workspace: workspaceId, requested_timezone: timezone }) : await supabase.rpc("credit_snapshot", { requested_timezone: timezone });
    if (error) {
      if (workspaceId) throw new CreditError("You do not have permission to view workspace credits.", error.code || "CREDITS_FORBIDDEN");
      try { return await legacySummary(user, timezone); }
      catch (legacyError) {
        if (missingSchema(error) || missingSchema(legacyError)) return localSummary(true);
        throw new CreditError("Credits could not be verified. Please refresh before starting a run.", legacyError.code || error.code);
      }
    }
    return normalize(data);
  },

  async consume({ action, model }) {
    const user = await sessionUser();
    if (!user) throw new CreditError("Sign in to use server-backed credits.", "AUTH_REQUIRED");
    const workspaceId = teamService.activeWorkspaceId();
    const { data, error } = await supabase.rpc(workspaceId ? "consume_workspace_credits" : "consume_credits", {
      ...(workspaceId ? { target_workspace: workspaceId } : {}),
      usage_action: action,
      usage_model: model
    });
    if (error) {
      const legacy = workspaceId ? { error } : await supabase.rpc("consume_credits", { usage_action: action, usage_model: model, requested_credits: action === "Response retry" ? 2 : 3 });
      if (!legacy.error) return this.getSummary();
      if (!workspaceId && (missingSchema(error) || missingSchema(legacy.error))) {
        const state = readLocal(); const cost = action === "Response retry" ? 2 : 3;
        if (state.remaining < cost) throw new CreditError("You do not have enough credits for this run.", "INSUFFICIENT_CREDITS");
        state.remaining -= cost; state.usage.unshift({ id: crypto.randomUUID(), action, model, credits: cost, created_at: new Date().toISOString() }); writeLocal(state);
        return localSummary(true);
      }
      const insufficient = error.message?.includes("INSUFFICIENT_CREDITS");
      const paymentRequired = error.message?.includes("SUBSCRIPTION_PAYMENT_REQUIRED");
      throw new CreditError(paymentRequired ? "Paid credits are locked until Dodo confirms renewal payment. Unused credits do not roll over." : insufficient ? "You do not have enough credits for this run." : "The credit debit was not confirmed. No run was started.", paymentRequired ? "SUBSCRIPTION_PAYMENT_REQUIRED" : insufficient ? "INSUFFICIENT_CREDITS" : error.code);
    }
    return normalize(data);
  },

  async subscribe(onChange) {
    const user = await sessionUser();
    if (!user) return () => {};
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try { onChange(await this.getSummary()); } catch (error) { onChange(null, error); }
      finally { refreshing = false; }
    };
    let channel;
    let switching = false;
    const connect = () => {
      const workspaceId = teamService.activeWorkspaceId();
      channel = supabase.channel(`credits:${workspaceId || user.id}`);
      if (workspaceId) channel = channel
        .on("postgres_changes", { event: "*", schema: "public", table: "workspace_credit_wallets", filter: `workspace_id=eq.${workspaceId}` }, refresh)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "workspace_credit_usage", filter: `workspace_id=eq.${workspaceId}` }, refresh);
      else channel = channel
        .on("postgres_changes", { event: "*", schema: "public", table: "credit_wallets", filter: `user_id=eq.${user.id}` }, refresh)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "credit_usage", filter: `user_id=eq.${user.id}` }, refresh);
      channel.subscribe();
    };
    const reconnect = async () => {
      if (switching) return;
      switching = true;
      try {
        if (channel) await supabase.removeChannel(channel);
        connect();
        await refresh();
      } finally { switching = false; }
    };
    connect();
    addEventListener("mythmind:workspace", reconnect);
    return () => { removeEventListener("mythmind:workspace", reconnect); if (channel) supabase.removeChannel(channel); };
  }
});