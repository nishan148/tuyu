import { Composio, AuthConfigTypes } from "@composio/core";

const FEATURED_SLUGS = ["gmail", "googlecalendar", "googledrive", "googledocs", "googlesheets", "github", "slack", "notion", "linear", "trello", "discord", "dropbox", "hubspot", "salesforce", "instagram", "linkedin", "youtube"];
const TOOL_HINTS = Object.freeze({
  gmail: ["GMAIL_FETCH_EMAILS", "GMAIL_GET_PROFILE"],
  googlecalendar: ["GOOGLECALENDAR_LIST_EVENTS", "GOOGLECALENDAR_FIND_EVENT"],
  github: ["GITHUB_GET_THE_AUTHENTICATED_USER", "GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER"],
  notion: ["NOTION_GET_SELF", "NOTION_SEARCH_NOTION_PAGE"],
  slack: ["SLACK_FETCH_CONVERSATION_HISTORY", "SLACK_LIST_ALL_CHANNELS"],
  googledrive: ["GOOGLEDRIVE_LIST_FILES", "GOOGLEDRIVE_FIND_FILE"],
  googledocs: ["GOOGLEDOCS_SEARCH_DOCUMENTS", "GOOGLEDOCS_GET_DOCUMENT_BY_ID"],
  googlesheets: ["GOOGLESHEETS_GET_SPREADSHEET_INFO", "GOOGLESHEETS_SEARCH_SPREADSHEETS"],
  linear: ["LINEAR_LIST_ISSUES", "LINEAR_GET_CURRENT_USER"],
  trello: ["TRELLO_GET_MEMBERS_ID_BOARDS", "TRELLO_GET_MEMBER"],
  discord: ["DISCORD_LIST_MY_GUILDS", "DISCORD_GET_CURRENT_USER"]
});

let client;
let catalogCache;
let catalogCacheAt = 0;
const toolCache = new Map();
const TOOL_CACHE_MS = 10 * 60_000;

const getClient = () => {
  if (!process.env.COMPOSIO_API_KEY) throw new Error("COMPOSIO_API_KEY is not configured on the server.");
  client ??= new Composio({ apiKey: process.env.COMPOSIO_API_KEY });
  return client;
};

const normalizeToolkit = (toolkit) => ({
  slug: toolkit.slug,
  name: toolkit.name,
  description: toolkit.meta?.description || `Connect ${toolkit.name} to MythMind.`,
  logo: toolkit.meta?.logo || `https://logos.composio.dev/api/${toolkit.slug}`,
  appUrl: toolkit.meta?.appUrl || "",
  categories: (toolkit.meta?.categories || []).map((category) => category.name || category.slug),
  toolsCount: toolkit.meta?.toolsCount || 0,
  authSchemes: toolkit.authSchemes || toolkit.composioManagedAuthSchemes || [],
  managed: Boolean(toolkit.composioManagedAuthSchemes?.length),
  noAuth: Boolean(toolkit.noAuth)
});

const accountToolkitSlug = (account) => account.toolkit?.slug || account.authConfig?.toolkit?.slug || account.toolkitSlug || "";
const normalizeAccount = (account) => ({
  id: account.id,
  toolkitSlug: accountToolkitSlug(account),
  status: account.status,
  connectedAt: account.createdAt || account.updatedAt || null,
  enabled: account.isDisabled !== true && account.status !== "DISABLED",
  label: account.connectionData?.name || account.connectionData?.email || account.connectionData?.accountId || "Connected account"
});

async function listUserAccounts(userId) {
  const composio = getClient();
  try {
    const response = await composio.connectedAccounts.list({ userIds: [userId] });
    if (response.items?.length) return response.items;
    const raw = await composio.client.connectedAccounts.list({ user_ids: [userId] });
    return raw.items || [];
  } catch (error) {
    console.warn("Composio user-filtered account lookup failed", error);
    throw error;
  }
}

const featuredRank = (slug) => {
  const rank = FEATURED_SLUGS.indexOf(slug);
  return rank === -1 ? FEATURED_SLUGS.length : rank;
};

export async function listCatalog(userId, search = "", options = {}) {
  const composio = getClient();
  if (!catalogCache || Date.now() - catalogCacheAt > 10 * 60_000) {
    const toolkits = await composio.toolkits.get();
    catalogCache = toolkits.map(normalizeToolkit).filter((toolkit) => !toolkit.noAuth);
    catalogCacheAt = Date.now();
  }
  const accounts = (await listUserAccounts(userId)).map(normalizeAccount);
  const byToolkit = Map.groupBy(accounts, (account) => account.toolkitSlug);
  const query = search.trim().toLowerCase();
  const connectedOnly = options.connectedOnly === true;
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(48, Math.max(12, Number(options.limit) || 24));
  const filtered = catalogCache
    .filter((toolkit) => !query || `${toolkit.name} ${toolkit.slug} ${toolkit.description} ${toolkit.categories.join(" ")}`.toLowerCase().includes(query))
    .filter((toolkit) => !connectedOnly || (byToolkit.get(toolkit.slug) || []).length > 0)
    .sort((left, right) => {
      const connectedDifference = Number((byToolkit.get(right.slug) || []).some((account) => account.status === "ACTIVE")) - Number((byToolkit.get(left.slug) || []).some((account) => account.status === "ACTIVE"));
      return connectedDifference || featuredRank(left.slug) - featuredRank(right.slug) || left.name.localeCompare(right.name);
    });
  const start = (page - 1) * limit;
  const apps = filtered
    .slice(start, start + limit)
    .map((toolkit) => ({ ...toolkit, connections: byToolkit.get(toolkit.slug) || [], connected: (byToolkit.get(toolkit.slug) || []).some((account) => account.status === "ACTIVE") }));
  return { apps, total: filtered.length, page, hasMore: start + apps.length < filtered.length };
}

async function resolveAuthConfig(toolkitSlug) {
  const composio = getClient();
  const response = await composio.authConfigs.list();
  const matching = (response.items || []).filter((config) => config.toolkit?.slug === toolkitSlug && config.status === "ENABLED");
  const preferred = matching.find((config) => config.isComposioManaged) || matching[0];
  if (preferred) return preferred;
  const toolkit = await composio.toolkits.get(toolkitSlug);
  if (!toolkit.composioManagedAuthSchemes?.length) {
    const error = new Error(`${toolkit.name} requires a project-specific credential configuration before users can connect it.`);
    error.statusCode = 409;
    throw error;
  }
  return composio.authConfigs.create(toolkitSlug, {
    type: AuthConfigTypes.COMPOSIO_MANAGED,
    name: `MythMind ${toolkit.name}`,
    isEnabledForToolRouter: true
  });
}

export async function initiateConnection(userId, toolkitSlug, callbackUrl) {
  const composio = getClient();
  const authConfig = await resolveAuthConfig(toolkitSlug);
  const request = await composio.connectedAccounts.link(userId, authConfig.id, { callbackUrl });
  return { id: request.id, status: request.status, redirectUrl: request.redirectUrl };
}

async function ownAccount(userId, accountId) {
  const account = (await listUserAccounts(userId)).find((item) => item.id === accountId);
  if (!account) {
    const error = new Error("Connection not found for the signed-in user.");
    error.statusCode = 404;
    throw error;
  }
  return account;
}

export async function disconnectAccount(userId, accountId) {
  const composio = getClient();
  await ownAccount(userId, accountId);
  await composio.connectedAccounts.delete(accountId);
  return { ok: true };
}

export async function testConnection(userId, accountId) {
  const composio = getClient();
  const account = await ownAccount(userId, accountId);
  if (account.status !== "ACTIVE") return { ok: false, status: account.status, message: `Connection is ${String(account.status).toLowerCase()}.` };
  const toolkitSlug = accountToolkitSlug(account);
  const tools = await composio.tools.getRawComposioTools({ toolkits: [toolkitSlug], limit: 25 });
  const items = Array.isArray(tools) ? tools : tools.items || [];
  const preferred = TOOL_HINTS[toolkitSlug]?.map((slug) => items.find((tool) => tool.slug === slug)).find(Boolean);
  const harmless = preferred || items.find((tool) => /(?:GET_CURRENT|GET_PROFILE|GET_SELF|LIST_|FETCH_)/.test(tool.slug));
  if (!harmless) return { ok: true, status: "ACTIVE", message: `Authenticated. ${items.length} tools are available.` };
  try {
    await composio.tools.execute(harmless.slug, { userId, arguments: {}, dangerouslySkipVersionCheck: true });
    return { ok: true, status: "ACTIVE", tool: harmless.slug, message: "Connection authenticated and a read-only tool responded." };
  } catch (error) {
    return { ok: true, status: "ACTIVE", tool: harmless.slug, message: `Authentication is active. The test tool needs additional input: ${error.message.split("\n")[0]}` };
  }
}

const ACTION_PATTERNS = Object.freeze({
  gmail: /(email|gmail|inbox|mail)/i,
  googlecalendar: /(calendar|meeting|event|schedule)/i,
  github: /(github|repository|repo|pull request|issue|commit)/i,
  slack: /(slack|channel|workspace message)/i,
  notion: /(notion|page|database)/i,
  googledrive: /(google drive|drive file)/i,
  googledocs: /(google doc|document)/i,
  googlesheets: /(google sheet|spreadsheet)/i,
  linear: /(linear|ticket)/i,
  trello: /(trello|board|card)/i,
  discord: /(discord|guild)/i
});

const CONNECTED_APPS_QUERY_PATTERN = /\b(?:which|what|list|show|check)\b.{0,80}\b(?:connected|enabled)\b.{0,30}\b(?:apps?|tools?|integrations?|accounts?)\b|\b(?:which|what|list|show|check)\b.{0,80}\b(?:apps?|tools?|integrations?|accounts?)\b.{0,30}\b(?:connected|enabled)\b|\b(?:connected|enabled)\b.{0,30}\b(?:apps?|tools?|integrations?|accounts?)\b|\bwhat\b.{0,40}\baccess\s+to\b/i;
const APP_ACTION_PATTERN = /\b(?:check|fetch|read|show|list|find|search|send|write|draft|reply|forward|archive|delete|remove|trash|mark|edit|update|create|schedule|upload|download|share|post|publish)\b/i;
const APP_CONTEXT_PATTERN = /\b(?:my|mine|connected|account|inbox|mailbox|email|gmail|calendar|meeting|drive|document|spreadsheet|github|repository|slack|notion|linear|trello|discord|dropbox|hubspot|salesforce|instagram|linkedin|youtube)\b/i;

export const isConnectedAppsQuery = (prompt) => CONNECTED_APPS_QUERY_PATTERN.test(String(prompt || ""));
export const isConnectedAppRequest = (prompt) => {
  const value = String(prompt || "");
  return isConnectedAppsQuery(value) || (APP_ACTION_PATTERN.test(value) && APP_CONTEXT_PATTERN.test(value));
};

const WRITE_TOOL_PATTERN = /(?:^|_)(?:ADD|ARCHIVE|ASSIGN|CREATE|DELETE|FORWARD|INVITE|MODIFY|MOVE|PATCH|PUBLISH|REMOVE|REPLY|SEND|SHARE|TRASH|UNTRASH|UPDATE|UPLOAD)(?:_|$)/i;
const EXPLICIT_WRITE_PATTERN = /\b(add|archive|assign|create|delete|edit|forward|invite|mark|modify|move|publish|remove|reply|send|share|trash|untrash|update|upload)\b/i;
const NEGATED_WRITE_PATTERN = /\b(?:do not|don't|dont|never|without)\s+(?:actually\s+)?(?:add|archiv(?:e|ing)|assign|creat(?:e|ing)|delet(?:e|ing)|invit(?:e|ing)|mov(?:e|ing)|publish(?:ing)?|remov(?:e|ing)|reply(?:ing)?|send(?:ing)?|shar(?:e|ing)|updat(?:e|ing)|upload(?:ing)?)\b/i;

async function activeToolkitSlugs(userId) {
  return [...new Set((await listUserAccounts(userId)).filter((account) => account.status === "ACTIVE").map(accountToolkitSlug).filter(Boolean))];
}

export async function listConnectedApps(userId) {
  const accounts = (await listUserAccounts(userId)).filter((account) => account.status === "ACTIVE").map(normalizeAccount);
  const grouped = Map.groupBy(accounts, (account) => account.toolkitSlug);
  return [...grouped].map(([slug, connections]) => ({
    slug,
    name: catalogCache?.find((toolkit) => toolkit.slug === slug)?.name || slug.replace(/(^|[-_])(\w)/g, (_, __, letter) => ` ${letter.toUpperCase()}`).trim(),
    connections: connections.length
  }));
}

const tokenize = (value) => String(value || "").toLowerCase().replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^a-z0-9]+/).filter((token) => token.length > 1);
const INTENT_EXPANSIONS = Object.freeze({
  read: ["fetch", "get", "list", "search"], fetch: ["read", "get", "list"], find: ["search", "fetch", "list"],
  send: ["email", "message", "create"], write: ["create", "send", "draft"], draft: ["create", "update", "list"],
  edit: ["update", "modify", "patch"], change: ["update", "modify", "patch"], archive: ["move", "update"],
  delete: ["remove", "trash"], trash: ["delete", "move"], reply: ["respond", "send"], forward: ["send", "message"],
  email: ["gmail", "message", "mail"], inbox: ["gmail", "email", "message"], meeting: ["calendar", "event"],
  file: ["drive", "document"], spreadsheet: ["sheet"], repository: ["github", "repo"], ticket: ["issue", "linear"]
});

const expandedTokens = (value) => {
  const base = tokenize(value);
  return new Set(base.flatMap((token) => [token, ...(INTENT_EXPANSIONS[token] || [])]));
};

const toolkitMatchesPrompt = (slug, prompt) => {
  if (ACTION_PATTERNS[slug]?.test(prompt)) return true;
  const words = slug.replace(/google(?=\w)/, "google ").replace(/([a-z])([A-Z])/g, "$1 $2").split(/[-_\s]+/).filter((word) => word.length > 2);
  return words.some((word) => new RegExp(`\\b${word}\\b`, "i").test(prompt));
};

async function toolsForToolkit(toolkitSlug) {
  const cached = toolCache.get(toolkitSlug);
  if (cached && Date.now() - cached.at < TOOL_CACHE_MS) return cached.tools;
  const result = await getClient().tools.getRawComposioTools({ toolkits: [toolkitSlug], limit: 999 });
  const tools = Array.isArray(result) ? result : result.items || [];
  toolCache.set(toolkitSlug, { at: Date.now(), tools });
  return tools;
}

const scoreTool = (tool, promptTokens, prompt) => {
  const slugTokens = tokenize(tool.slug);
  const nameTokens = tokenize(tool.name);
  const descriptionTokens = new Set(tokenize(tool.description));
  let score = 0;
  for (const token of promptTokens) {
    if (slugTokens.includes(token)) score += 9;
    if (nameTokens.includes(token)) score += 7;
    if (descriptionTokens.has(token)) score += 2;
  }
  if ((tool.tags || []).includes("important")) score += 2;
  if (/\b(send|reply|forward)\b/i.test(prompt) && /_(SEND|REPLY|FORWARD)_?/.test(tool.slug)) score += 25;
  if (/\b(draft)\b/i.test(prompt) && /_DRAFT/.test(tool.slug)) score += 20;
  if (/\b(delete|remove|trash)\b/i.test(prompt) && /_(DELETE|REMOVE|TRASH|MOVE_TO_TRASH)/.test(tool.slug)) score += 25;
  if (/\b(fetch|read|show|find|search|recent|latest|unread|inbox)\b/i.test(prompt) && /_(FETCH|GET|LIST|SEARCH)_?/.test(tool.slug)) score += 18;
  if (/\b(latest|recent|newest|inbox|emails?)\b/i.test(prompt) && /_FETCH_EMAILS$/.test(tool.slug)) score += 45;
  if (/\b(latest|recent|newest|inbox|emails?)\b/i.test(prompt) && /_BY_(?:MESSAGE_)?ID$/.test(tool.slug)) score -= 35;
  if (/\b(edit|update|modify|change|label|archive|mark)\b/i.test(prompt) && /_(UPDATE|MODIFY|PATCH|ADD_LABEL|REMOVE_LABEL|MOVE)_?/.test(tool.slug)) score += 20;
  return score;
};

export function rankToolkitTools(tools, prompt, limit = 24) {
  const promptTokens = expandedTokens(prompt);
  return tools.map((tool) => ({ tool, score: scoreTool(tool, promptTokens, prompt) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(({ tool }) => tool);
}

export async function getChatTools(userId, prompt, history = []) {
  const toolkits = await activeToolkitSlugs(userId);
  if (!toolkits.length) return [];
  const context = [...history.slice(-4).map((message) => message.content), prompt].join("\n");
  let requested = toolkits.filter((slug) => toolkitMatchesPrompt(slug, context));
  if (!requested.length && toolkits.length === 1 && /\b(send|fetch|read|list|find|search|create|edit|update|delete|remove|reply|draft|message|file|event|issue|task)\b/i.test(prompt)) requested = toolkits;
  if (!requested.length) return [];
  const catalogs = await Promise.all(requested.map(toolsForToolkit));
  return rankToolkitTools(catalogs.flat(), context);
}

const DESTRUCTIVE_TOOL_PATTERN = /(?:^|_)(?:BATCH_DELETE|DELETE|PERMANENTLY_DELETE)(?:_|$)/i;
const CONFIRMATION_PATTERN = /\b(?:confirm(?:ed)?|yes[,. ]+(?:do it|delete|remove|trash)|go ahead|proceed|permanently delete)\b/i;

export async function executeChatTool(userId, tool, argumentsValue, prompt, context = prompt) {
  const toolkits = new Set(await activeToolkitSlugs(userId));
  const toolkitSlug = tool.toolkit?.slug || tool.toolkit?.name || "";
  if (!toolkitSlug || !toolkits.has(toolkitSlug)) {
    const error = new Error("That connected-app tool is not active for this user.");
    error.statusCode = 403;
    throw error;
  }
  const destructive = (tool.tags || []).includes("destructiveHint") || DESTRUCTIVE_TOOL_PATTERN.test(tool.slug);
  if (destructive && (!CONFIRMATION_PATTERN.test(prompt) || !EXPLICIT_WRITE_PATTERN.test(context))) {
    const error = new Error(`Confirmation required before ${tool.name || tool.slug}. Ask the user to confirm this destructive action in a new message.`);
    error.statusCode = 409;
    error.confirmationRequired = true;
    throw error;
  }
  if (!destructive && WRITE_TOOL_PATTERN.test(tool.slug) && (!EXPLICIT_WRITE_PATTERN.test(context) || NEGATED_WRITE_PATTERN.test(prompt))) {
    const error = new Error(`The ${tool.name || tool.slug} action can change external data. Ask the user to explicitly request the write action before running it.`);
    error.statusCode = 409;
    throw error;
  }
  return getClient().tools.execute(tool.slug, {
    userId,
    arguments: argumentsValue,
    dangerouslySkipVersionCheck: true
  }, { signal: AbortSignal.timeout(45_000) });
}

export async function resolveChatTools(userId, prompt) {
  const composio = getClient();
  const connected = new Set((await listUserAccounts(userId)).filter((account) => account.status === "ACTIVE").map(accountToolkitSlug));
  const requested = Object.entries(ACTION_PATTERNS).filter(([slug, pattern]) => connected.has(slug) && pattern.test(prompt)).map(([slug]) => slug);
  if (!requested.length) return null;
  const result = await composio.tools.getRawComposioTools({ toolkits: requested, search: prompt, limit: 8 });
  const tools = (Array.isArray(result) ? result : result.items || []).map((tool) => ({ slug: tool.slug, name: tool.name, description: tool.description, toolkit: tool.toolkit?.slug || tool.toolkit?.name }));
  return { toolkits: requested, tools };
}