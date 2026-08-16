import { accessTokenFromRequest, authenticateRequest, userClientFromToken } from "./auth-service.js";
import { applySupabaseMigration, completeSupabaseOAuth, createSupabaseProject, listSupabaseOrganizations, listSupabaseProjects, resolveSupabaseProject, startSupabaseOAuth, supabaseConnection } from "./supabase-management-service.js";
import { serverEnv } from "./runtime-config.js";

const send = (res, status, payload) => res.status(status).json(payload);
const headerValue = (req, name) => {
  const key = Object.keys(req.headers || {}).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? req.headers[key] : req.get?.(name);
};
const first = (value) => String(value || "").split(",", 1)[0].trim();
const requestOrigin = (req) => {
  const configured = serverEnv("APP_URL");
  if (configured) return new URL(configured).origin;
  const protocol = first(headerValue(req, "x-forwarded-proto") || req.protocol || "http");
  const host = first(headerValue(req, "x-forwarded-host") || headerValue(req, "host") || "localhost");
  if (!/^(?:http|https)$/.test(protocol) || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) throw Object.assign(new Error("The callback origin is invalid."), { statusCode: 400 });
  return `${protocol}://${host}`;
};
const oauthReturnOrigin = (req) => {
  const redirectUri = serverEnv("SUPABASE_OAUTH_REDIRECT_URI");
  return redirectUri ? new URL(redirectUri).origin : requestOrigin(req);
};
const requestPath = (req) => {
  const forwarded = req.query?.supabase_path || headerValue(req, "x-supabase-path");
  if (forwarded) return String(forwarded).startsWith("/") ? String(forwarded) : `/${forwarded}`;
  const pathname = new URL(req.originalUrl || req.url || "/", "http://localhost").pathname;
  return pathname.replace(/^\/api\/supabase(?=\/|$)/, "").replace(/^\/\.netlify\/functions\/supabase(?=\/|$)/, "") || "/";
};
const redirect = (res, location) => {
  if (typeof res.redirect === "function") return res.redirect(302, location);
  res.statusCode = 302; res.setHeader("Location", location); return res.end();
};

export async function supabaseApiHandler(req, res) {
  const path = requestPath(req);
  if (req.method === "GET" && path === "/callback") {
    try {
      const returnTo = await completeSupabaseOAuth({ code: req.query?.code, state: req.query?.state, error: req.query?.error, errorDescription: req.query?.error_description });
      return redirect(res, new URL(returnTo, oauthReturnOrigin(req)).href);
    } catch (error) {
      console.error("Supabase OAuth callback error", error);
      const fallback = new URL("/studio", oauthReturnOrigin(req));
      fallback.searchParams.set("supabase", "error");
      fallback.searchParams.set("reason", String(error.message || "OAuth failed").slice(0, 180));
      return redirect(res, fallback.href);
    }
  }
  try {
    const user = await authenticateRequest(req);
    if (!user) return send(res, 401, { error: "Sign in is required to manage Supabase backends." });
    const workspaceId = headerValue(req, "x-workspace-id");
    if (!workspaceId) return send(res, 403, { error: "Join your workspace before using a backend." });
    const client = userClientFromToken(accessTokenFromRequest(req));
    const { data: allowed, error: permissionError } = await client.rpc("workspace_has_permission", { target_workspace: workspaceId, permission_name: "integrations" });
    if (permissionError || !allowed) return send(res, 403, { error: "You do not have permission to access backend integrations in this workspace." });
    if (req.method === "POST" && path === "/connect") {
      const redirectUri = serverEnv("SUPABASE_OAUTH_REDIRECT_URI") || `${requestOrigin(req)}/api/supabase/callback`;
      return send(res, 200, await startSupabaseOAuth(workspaceId, redirectUri, String(req.body?.returnTo || "/studio?supabase=returned"), client));
    }
    if (req.method === "GET" && path === "/status") return send(res, 200, await supabaseConnection(workspaceId, client));
    if (req.method === "GET" && path === "/projects") return send(res, 200, await listSupabaseProjects(workspaceId, client));
    if (req.method === "GET" && path === "/organizations") return send(res, 200, await listSupabaseOrganizations(workspaceId, client));
    if (req.method === "POST" && path === "/projects") return send(res, 201, await createSupabaseProject(workspaceId, req.body, client));
    if (req.method === "POST" && path === "/project") {
      const project = { ...await resolveSupabaseProject(workspaceId, req.body?.projectRef, client) };
      delete project.publishableKey;
      return send(res, 200, { project });
    }
    if (req.method === "POST" && path === "/migrations") return send(res, 200, await applySupabaseMigration(workspaceId, req.body, client));
    return send(res, 404, { error: "Supabase backend endpoint not found." });
  } catch (error) {
    console.error("Supabase backend API error", error);
    return send(res, error.statusCode || 500, { error: error.message || "Supabase backend request failed." });
  }
}
