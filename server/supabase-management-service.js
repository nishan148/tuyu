import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, serverEnv } from "./runtime-config.js";

const API_BASE = "https://api.supabase.com/v1";
const OAUTH_AUTHORIZE_URL = `${API_BASE}/oauth/authorize`;
const OAUTH_TOKEN_URL = `${API_BASE}/oauth/token`;
const callbackClient = SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const httpError = (message, statusCode = 500) => Object.assign(new Error(message), { statusCode });
const requireClient = (client) => {
  if (!client) throw httpError("The platform Supabase client is unavailable.", 503);
  return client;
};
const oauthConfig = () => {
  const clientId = serverEnv("SUPABASE_OAUTH_CLIENT_ID");
  const clientSecret = serverEnv("SUPABASE_OAUTH_CLIENT_SECRET");
  const encodedKey = serverEnv("SUPABASE_OAUTH_ENCRYPTION_KEY");
  const key = encodedKey ? Buffer.from(encodedKey, "base64") : Buffer.alloc(0);
  if (!clientId || !clientSecret || key.length !== 32) {
    throw httpError("Native Supabase OAuth is not configured. Add the OAuth client ID, client secret, and a 32-byte base64 encryption key.", 503);
  }
  return { clientId, clientSecret, key };
};
const encrypt = (value) => {
  const { key } = oauthConfig();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
};
const decrypt = (value) => {
  const [version, iv, tag, ciphertext] = String(value || "").split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw httpError("The stored Supabase credential is invalid. Reconnect Supabase.", 409);
  const decipher = createDecipheriv("aes-256-gcm", oauthConfig().key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
};
const hashState = (state) => createHmac("sha256", oauthConfig().key).update(state).digest("hex");
const basicAuth = () => Buffer.from(`${oauthConfig().clientId}:${oauthConfig().clientSecret}`).toString("base64");

async function tokenRequest(values) {
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: `Basic ${basicAuth()}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(values),
    signal: AbortSignal.timeout(30_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw httpError(payload.error_description || payload.message || payload.error || "Supabase rejected the OAuth token request.", response.status || 502);
  return payload;
}

async function readConnection(workspaceId, client) {
  const { data, error } = await requireClient(client).rpc("read_studio_supabase_connection", { target_workspace: workspaceId }).maybeSingle();
  if (error) throw error;
  return data;
}

async function storeTokens(workspaceId, tokens, client, previous = null) {
  const refreshToken = tokens.refresh_token || (previous ? decrypt(previous.refresh_token_ciphertext) : "");
  if (!refreshToken) throw httpError("Supabase did not return a refresh token. Reconnect the account.", 409);
  const now = Date.now();
  const record = {
    access_token_ciphertext: encrypt(tokens.access_token),
    refresh_token_ciphertext: encrypt(refreshToken),
    token_expires_at: tokens.expires_in ? new Date(now + Number(tokens.expires_in) * 1000).toISOString() : null,
    updated_at: new Date(now).toISOString()
  };
  const { error } = await requireClient(client).rpc("upsert_studio_supabase_connection", {
    target_workspace: workspaceId,
    encrypted_access_token: record.access_token_ciphertext,
    encrypted_refresh_token: record.refresh_token_ciphertext,
    access_token_expires_at: record.token_expires_at
  });
  if (error) throw error;
  return record;
}

async function accessToken(workspaceId, client) {
  const connection = await readConnection(workspaceId, client);
  if (!connection) throw httpError("Connect Supabase before using a Studio backend.", 409);
  const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at).getTime() : 0;
  if (!expiresAt || expiresAt > Date.now() + 60_000) return { token: decrypt(connection.access_token_ciphertext), connection };
  const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(connection.refresh_token_ciphertext) });
  const stored = await storeTokens(workspaceId, tokens, client, connection);
  return { token: tokens.access_token, connection: { ...connection, ...stored } };
}

async function managementRequest(workspaceId, client, path, options = {}, retry = true) {
  const { token } = await accessToken(workspaceId, client);
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
    signal: AbortSignal.timeout(45_000)
  });
  if (response.status === 401 && retry) {
    const connection = await readConnection(workspaceId, client);
    if (!connection) throw httpError("The Supabase connection is no longer available.", 401);
    const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(connection.refresh_token_ciphertext) });
    await storeTokens(workspaceId, tokens, client, connection);
    return managementRequest(workspaceId, client, path, options, false);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.message || payload.error_description || payload.error || `Supabase Management API returned ${response.status}.`;
    const suffix = response.status === 403 && path.includes("/database/migrations") ? " Your Supabase OAuth app may not have access to the database migrations endpoint." : "";
    throw httpError(`${message}${suffix}`, response.status);
  }
  return payload;
}

const normalizeProject = (value) => {
  const ref = String(value?.ref || value?.id || "");
  if (!/^[a-z0-9]{20}$/i.test(ref)) return null;
  return { ref, name: String(value.name || ref), organizationId: String(value.organization_id || value.organization_slug || ""), region: String(value.region || ""), status: String(value.status || "") };
};
const normalizeOrganization = (value) => {
  const id = String(value?.id || value?.slug || "");
  if (!id || id.length > 160) return null;
  return { id, slug: String(value.slug || id), name: String(value.name || value.slug || id) };
};

export async function startSupabaseOAuth(workspaceId, redirectUri, returnTo, client) {
  const { clientId } = oauthConfig();
  requireClient(client);
  if (!/^https?:\/\//.test(redirectUri)) throw httpError("The Supabase OAuth callback URL is invalid.", 400);
  if (!returnTo.startsWith("/") || returnTo.startsWith("//") || returnTo.length > 1200) throw httpError("The Studio return URL is invalid.", 400);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const { error } = await client.rpc("create_studio_supabase_oauth_transaction", {
    target_workspace: workspaceId,
    transaction_state_hash: hashState(state),
    transaction_code_verifier_ciphertext: encrypt(verifier),
    transaction_redirect_uri: redirectUri,
    transaction_return_to: returnTo,
    transaction_expires_at: new Date(Date.now() + 10 * 60_000).toISOString()
  });
  if (error) throw error;
  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256" });
  return { redirectUrl: url.href };
}

export async function completeSupabaseOAuth({ code, state, error: oauthError, errorDescription }) {
  if (oauthError) throw httpError(errorDescription || oauthError, 400);
  if (!code || !state) throw httpError("Supabase OAuth returned without a code or state.", 400);
  const stateHash = hashState(state);
  const { data: transaction, error } = await requireClient(callbackClient)
    .rpc("read_studio_supabase_oauth_transaction", { requested_state_hash: stateHash }).maybeSingle();
  if (error) throw error;
  if (!transaction) throw httpError("This Supabase OAuth request expired or was already used. Start the connection again.", 400);
  const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: transaction.redirect_uri, code_verifier: decrypt(transaction.code_verifier_ciphertext) });
  if (!tokens.refresh_token) throw httpError("Supabase did not return a refresh token. Reconnect the account.", 409);
  const tokenExpiresAt = tokens.expires_in ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString() : null;
  const { error: completionError } = await callbackClient.rpc("complete_studio_supabase_oauth_transaction", {
    requested_state_hash: stateHash,
    encrypted_access_token: encrypt(tokens.access_token),
    encrypted_refresh_token: encrypt(tokens.refresh_token),
    access_token_expires_at: tokenExpiresAt
  });
  if (completionError) throw completionError;
  return transaction.return_to;
}

export async function supabaseConnection(workspaceId, client) {
  const connection = await readConnection(workspaceId, client);
  return { connected: Boolean(connection), account: connection ? { label: "Supabase account", connectedAt: connection.connected_at } : null };
}

export async function listSupabaseProjects(workspaceId, client) {
  const connection = await readConnection(workspaceId, client);
  if (!connection) return { connected: false, account: null, projects: [] };
  const payload = await managementRequest(workspaceId, client, "/projects");
  const records = Array.isArray(payload) ? payload : payload.projects || payload.items || [];
  const projects = records.map(normalizeProject).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  return { connected: true, account: { label: "Supabase account", connectedAt: connection.connected_at }, projects };
}

export async function listSupabaseOrganizations(workspaceId, client) {
  const payload = await managementRequest(workspaceId, client, "/organizations");
  const records = Array.isArray(payload) ? payload : payload.organizations || payload.items || [];
  return { connected: true, organizations: records.map(normalizeOrganization).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function createSupabaseProject(workspaceId, payload, client) {
  const organizationSlug = String(payload?.organizationId || "").trim();
  const name = String(payload?.name || "").trim();
  const regionSelection = String(payload?.region || "").trim();
  const databasePassword = String(payload?.databasePassword || "");
  if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{1,78}[A-Za-z0-9]$/.test(name) || name.includes(".")) throw httpError("Use a 3-80 character project name without dots.", 400);
  if (!/^[A-Za-z0-9_-]{2,160}$/.test(organizationSlug)) throw httpError("Choose a valid Supabase organization.", 400);
  if (!["americas", "emea", "apac"].includes(regionSelection)) throw httpError("Choose a valid Supabase region.", 400);
  if (databasePassword.length < 16 || databasePassword.length > 128) throw httpError("Use a database password between 16 and 128 characters.", 400);
  const organizations = (await listSupabaseOrganizations(workspaceId, client)).organizations;
  const organization = organizations.find((item) => item.slug === organizationSlug);
  if (!organization) throw httpError("That organization is not available to the connected account.", 404);
  const result = await managementRequest(workspaceId, client, "/projects", { method: "POST", body: JSON.stringify({ organization_slug: organization.slug, name, db_pass: databasePassword, region_selection: { type: "smartGroup", code: regionSelection } }) });
  const project = normalizeProject(result.project || result);
  return project ? { project, pending: true } : { project: null, pending: true, message: "Supabase accepted the request. Refresh the project list in a moment." };
}

export async function resolveSupabaseProject(workspaceId, projectRef, client) {
  const ref = String(projectRef || "");
  if (!/^[a-z0-9]{20}$/i.test(ref)) throw httpError("Choose a valid Supabase project.", 400);
  const { connected, projects } = await listSupabaseProjects(workspaceId, client);
  if (!connected) throw httpError("Connect Supabase before selecting a backend.", 409);
  const project = projects.find((item) => item.ref === ref);
  if (!project) throw httpError("That Supabase project is not available to the connected account.", 404);
  const payload = await managementRequest(workspaceId, client, `/projects/${ref}/api-keys?reveal=true`);
  const records = Array.isArray(payload) ? payload : payload.api_keys || payload.keys || payload.items || [];
  const key = records.find((item) => ["publishable", "anon"].includes(String(item.type || item.name || "").toLowerCase()));
  const publishableKey = key?.api_key || key?.key || key?.value || "";
  if (!publishableKey) throw httpError("Supabase did not return a publishable or anon key for this project.", 409);
  return { ...project, url: `https://${ref}.supabase.co`, publishableKey };
}

export async function applySupabaseMigration(workspaceId, payload, client) {
  const project = await resolveSupabaseProject(workspaceId, payload?.projectRef, client);
  const query = String(payload?.query || "").trim();
  if (payload?.confirmed !== true) throw httpError("Confirm the schema migration before applying it.", 409);
  if (!query || query.length > 60_000) throw httpError("A migration between 1 and 60000 characters is required.", 400);
  if (/\b(drop\s+(?:database|schema)|truncate|alter\s+(?:role|user)|create\s+(?:role|user)|service_role|pg_read_file|copy\s+.+\s+program)\b/i.test(query)) throw httpError("The generated migration contains a database-wide or privileged operation and was blocked.", 400);
  if (/\bcreate\s+table\b/i.test(query) && !/\benable\s+row\s+level\s+security\b/i.test(query)) throw httpError("Generated tables must enable row level security before this migration can run.", 400);
  const name = String(payload?.name || "mythmind_studio_schema").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "mythmind_studio_schema";
  const idempotencyKey = String(payload?.idempotencyKey || randomBytes(16).toString("hex")).slice(0, 120);
  const result = await managementRequest(workspaceId, client, `/projects/${project.ref}/database/migrations`, { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify({ query, name }) });
  return { ok: true, project: { ref: project.ref, name: project.name }, migration: name, result };
}
