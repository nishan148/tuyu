import { createClient } from "@supabase/supabase-js";
import DodoPayments from "dodopayments";
import { BILLING_PLANS, planFromProduct, publicPlan } from "./billing-plans.js";
import { SUPABASE_URL } from "./runtime-config.js";

const url = SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const admin = url && serviceRoleKey ? createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
let dodoClient;

const dodo = () => {
  if (!process.env.DODO_PAYMENTS_API_KEY) throw Object.assign(new Error("Billing is not configured on this server. Add DODO_PAYMENTS_API_KEY to the deployment environment and restart the server."), { statusCode: 503 });
  dodoClient ||= new DodoPayments({
    bearerToken: process.env.DODO_PAYMENTS_API_KEY,
    environment: process.env.DODO_PAYMENTS_ENVIRONMENT === "test_mode" ? "test_mode" : "live_mode"
  });
  return dodoClient;
};

const requireProductionBillingConfig = () => {
  const missing = ["DODO_PAYMENTS_API_KEY"].filter((name) => !process.env[name]?.trim());
  if (missing.length) throw Object.assign(new Error(`Billing deployment is missing: ${missing.join(", ")}.`), { statusCode: 503 });
  if (process.env.DODO_PAYMENTS_ENVIRONMENT && !["test_mode", "live_mode"].includes(process.env.DODO_PAYMENTS_ENVIRONMENT)) throw Object.assign(new Error("DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode."), { statusCode: 503 });
};

const requireAdmin = () => {
  if (!admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for billing webhooks.");
  return admin;
};

const safeOrigin = (req) => {
  const configured = process.env.APP_URL;
  if (configured) return new URL(configured).origin;
  const forwardedHost = req.headers["x-forwarded-host"];
  const host = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req.headers.host;
  const forwardedProtocol = req.headers["x-forwarded-proto"];
  const protocol = Array.isArray(forwardedProtocol) ? forwardedProtocol[0] : forwardedProtocol || req.protocol || "https";
  return new URL(`${protocol}://${host}`).origin;
};

const customerId = (subscription) => subscription.customer?.customer_id || subscription.customer?.id || subscription.customer_id || null;
const workspaceId = (subscription) => subscription.metadata?.workspace_id || null;
const paidStatus = "active";

export const billingCatalog = () => Object.values(BILLING_PLANS).map(publicPlan);

export async function createCheckout({ req, user, workspaceId: requestedWorkspaceId, planId }) {
  requireProductionBillingConfig();
  const plan = BILLING_PLANS[planId];
  if (!plan?.productId) throw Object.assign(new Error("Choose a valid paid plan."), { statusCode: 400 });
  const origin = safeOrigin(req);
  let checkout;
  try {
    checkout = await dodo().checkoutSessions.create({
      product_cart: [{ product_id: plan.productId, quantity: 1 }],
      customer: { email: user.email, name: user.user_metadata?.display_name || user.email?.split("@")[0] || "MythMind customer" },
      metadata: { workspace_id: requestedWorkspaceId, user_id: user.id, plan_id: plan.id },
      return_url: `${origin}/settings?billing=success#billing`,
      cancel_url: `${origin}/settings?billing=cancelled#billing`,
      feature_flags: { allow_discount_code: true, allow_customer_editing_email: false, allow_customer_editing_name: true },
      customization: { theme: "light", show_order_details: true }
    });
  } catch (error) {
    const detail = error?.error?.message || error?.message || "Dodo Payments rejected the checkout request.";
    throw Object.assign(new Error(`Dodo checkout failed: ${detail}`), { statusCode: Number(error?.statusCode || error?.status) || 502 });
  }
  if (!checkout.checkout_url) throw new Error("Dodo Payments did not return a checkout URL.");
  return { url: checkout.checkout_url };
}

export async function createPortal({ req, customerId: requestedCustomerId }) {
  requireProductionBillingConfig();
  if (!requestedCustomerId) throw Object.assign(new Error("No billing customer exists for this workspace yet."), { statusCode: 409 });
  const portal = await dodo().customers.customerPortal.create(requestedCustomerId, { return_url: `${safeOrigin(req)}/settings#billing` });
  return { url: portal.link };
}

export function unwrapWebhook(rawBody, headers) {
  if (!process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim()) throw new Error("Dodo webhook verification is not configured.");
  if (!serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for webhook processing.");
  const normalizedHeaders = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : String(value || "")]));
  return dodo().webhooks.unwrap(rawBody, { headers: normalizedHeaders, key: process.env.DODO_PAYMENTS_WEBHOOK_KEY });
}

export async function applySubscriptionWebhook(event, eventId) {
  if (!event.type.startsWith("subscription.")) return { ignored: true };
  const subscription = event.data;
  const plan = planFromProduct(subscription.product_id);
  const targetWorkspace = workspaceId(subscription);
  if (!plan || !targetWorkspace || !subscription.subscription_id) throw new Error("Webhook subscription is missing recognized MythMind metadata.");
  const status = String(subscription.status || event.type.split(".")[1]).toLowerCase();
  const { data, error } = await requireAdmin().rpc("apply_dodo_subscription_event", {
    webhook_event_id: eventId,
    webhook_event_type: event.type,
    target_workspace: targetWorkspace,
    dodo_subscription_id: subscription.subscription_id,
    dodo_customer_id: customerId(subscription),
    dodo_product_id: subscription.product_id,
    subscription_status: status,
    plan_identifier: plan.id,
    current_period_start: subscription.previous_billing_date || null,
    current_period_end: subscription.next_billing_date || null,
    cancel_at_period_end: Boolean(subscription.cancel_at_next_billing_date),
    event_payload: event
  });
  if (error) throw error;
  return { applied: Boolean(data), workspaceId: targetWorkspace, planId: status === paidStatus ? plan.id : null, status };
}

const reconciliationEventId = (subscription) => [
  "reconcile",
  subscription.subscription_id,
  subscription.status,
  subscription.product_id,
  subscription.previous_billing_date,
  subscription.next_billing_date
].join(":");

export async function reconcileWorkspaceSubscription(subscriptionRecord) {
  if (!subscriptionRecord?.dodo_subscription_id) return { checked: false, reason: "no_subscription" };
  requireProductionBillingConfig();
  const subscription = await dodo().subscriptions.retrieve(subscriptionRecord.dodo_subscription_id);
  const plan = planFromProduct(subscription.product_id);
  const targetWorkspace = workspaceId(subscription);
  if (!plan || targetWorkspace !== subscriptionRecord.workspace_id || subscription.subscription_id !== subscriptionRecord.dodo_subscription_id) {
    throw Object.assign(new Error("Dodo subscription ownership or product verification failed."), { statusCode: 409 });
  }
  const result = await applySubscriptionWebhook({ type: "subscription.reconciled", data: subscription }, reconciliationEventId(subscription));
  return { checked: true, status: subscription.status, planId: result.planId, applied: result.applied };
}
