import { accessTokenFromRequest, authenticateRequest, userClientFromToken } from "./auth-service.js";
import { applySubscriptionWebhook, billingCatalog, createCheckout, createPortal, unwrapWebhook } from "./billing-service.js";

const send = (res, status, payload) => res.status(status).json(payload);
const requestPath = (req) => req.path || new URL(req.url, "http://localhost").pathname.replace(/^\/api\/billing/, "") || "/";
const allowedMethods = "GET, POST, OPTIONS";

const billingContext = async (req, user) => {
  const workspaceId = req.headers["x-workspace-id"] || req.body?.workspaceId;
  if (!workspaceId) throw Object.assign(new Error("Choose a workspace before managing billing."), { statusCode: 400 });
  const client = userClientFromToken(accessTokenFromRequest(req));
  const [{ data: allowed, error: permissionError }, { data: subscription, error: subscriptionError }] = await Promise.all([
    client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: "billing" }),
    client.from("workspace_subscriptions").select("dodo_customer_id").eq("workspace_id", workspaceId).maybeSingle()
  ]);
  if (permissionError || !allowed) throw Object.assign(new Error("You do not have permission to manage workspace billing."), { statusCode: 403 });
  if (subscriptionError) throw subscriptionError;
  return { user, workspaceId, customerId: subscription?.dodo_customer_id || null };
};

export async function billingApiHandler(req, res) {
  try {
    const path = requestPath(req);
    res.setHeader?.("Cache-Control", "no-store");
    if (req.method === "OPTIONS") { res.setHeader?.("Allow", allowedMethods); return res.status(204).end(); }
    if (req.method === "POST" && path === "/webhook") {
      const rawBody = typeof req.rawBody === "string" ? req.rawBody : Buffer.isBuffer(req.rawBody) ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
      const event = unwrapWebhook(rawBody, req.headers);
      const eventId = req.headers["webhook-id"] || req.headers["svix-id"];
      if (!eventId) return send(res, 400, { error: "Webhook event ID is required." });
      return send(res, 200, await applySubscriptionWebhook(event, String(eventId)));
    }
    const user = await authenticateRequest(req);
    if (!user) return send(res, 401, { error: "Sign in is required to manage billing." });
    if (req.method === "GET" && path === "/plans") return send(res, 200, { plans: billingCatalog() });
    const context = await billingContext(req, user);
    if (req.method === "POST" && path === "/checkout") return send(res, 200, await createCheckout({ req, ...context, planId: req.body?.planId }));
    if (req.method === "POST" && path === "/portal") return send(res, 200, await createPortal({ req, ...context }));
    res.setHeader?.("Allow", allowedMethods);
    return send(res, 404, { error: "Billing endpoint not found." });
  } catch (error) {
    console.error("Billing API error", error);
    const webhookRequest = requestPath(req) === "/webhook";
    return send(res, error.statusCode || (webhookRequest ? 400 : 500), { error: webhookRequest ? "Webhook verification or processing failed." : error.message || "Billing request failed." });
  }
}
