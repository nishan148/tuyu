import { isIP } from "node:net";

const FIRECRAWL_API_URL = "https://api.firecrawl.dev/v2";
const FIRECRAWL_TIMEOUT_MS = 55_000;
const MAX_RESULTS = 4;
const MAX_EXCERPT_LENGTH = 7_000;
const PRIVATE_HOSTS = new Set(["localhost", "localhost.localdomain"]);
const BLOCKED_PAGE_PATTERN = /\b(?:access denied|captcha|forbidden|request could not be satisfied|verify you are human)\b/i;
const FRESHNESS_PATTERN = /\b(?:latest|current|currently|today|tonight|now|live|real[- ]?time|recent|newest|up[- ]to[- ]date|as of|this (?:week|month|year)|news|price|stock|weather|score|after \d{4}|before \d{4}|(?:19|20)\d{2})\b/i;
const DATE_PATTERN = /\b(?:19|20)\d{2}-\d{2}-\d{2}\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,\s*|\s+)(?:19|20)\d{2}\b/i;
const SEARCH_INTENT_PATTERN = /\b(?:browse|search|check|find|look up|research|verify)\s+(?:the\s+)?(?:web|internet|online)\b|\b(?:web|internet)\s+(?:search|research)\b/i;
const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;

const cleanText = (value, maxLength = MAX_EXCERPT_LENGTH) => String(value || "")
  .replace(/\0/g, "")
  .trim()
  .slice(0, maxLength);

const isPrivateAddress = (address) => {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "::1" || normalized === "::" || normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80:") || normalized.startsWith("::ffff:")) return true;
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  return parts[0] === 10
    || parts[0] === 127
    || parts[0] === 0
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168);
};

const isPublicHttpUrl = (value) => {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return false;
    if (PRIVATE_HOSTS.has(hostname) || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) return false;
    return !isIP(hostname.replace(/^\[|\]$/g, "")) || !isPrivateAddress(hostname);
  } catch {
    return false;
  }
};

const extractPublicUrls = (prompt) => {
  const urls = [];
  for (const match of String(prompt || "").matchAll(URL_PATTERN)) {
    const candidate = match[0].replace(/[),.;!?\]}]+$/g, "");
    if (isPublicHttpUrl(candidate) && !urls.includes(candidate)) urls.push(candidate);
    if (urls.length >= MAX_RESULTS) break;
  }
  return urls;
};

const sourceDomain = (value) => {
  const labels = new URL(value).hostname.replace(/^www\./, "").split(".");
  return labels.slice(-2).join(".");
};

const toFirecrawlDate = (isoDate) => {
  const [year, month, day] = isoDate.split("-");
  return `${month}/${day}/${year}`;
};

const getTimeFilter = (prompt) => {
  const value = String(prompt || "");
  const isoDates = [...value.matchAll(/\b((?:19|20)\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]);
  if (isoDates.length >= 2) return `sbd:1,cdr:1,cd_min:${toFirecrawlDate(isoDates[0])},cd_max:${toFirecrawlDate(isoDates[1])}`;
  if (/\b(?:past|last)\s+hour\b/i.test(value)) return "sbd:1,qdr:h";
  if (/\b(?:today|tonight|past 24 hours?|last 24 hours?|right now|real[- ]?time|live (?:price|score|weather|results?))\b/i.test(value)) return "sbd:1,qdr:d";
  if (/\b(?:this week|past week|last week|past 7 days?|last 7 days?)\b/i.test(value)) return "sbd:1,qdr:w";
  if (/\b(?:this month|past month|last month|past 30 days?|last 30 days?)\b/i.test(value)) return "sbd:1,qdr:m";
  if (/\b(?:this year|past year|last year|past 12 months?|last 12 months?)\b/i.test(value)) return "sbd:1,qdr:y";
  return FRESHNESS_PATTERN.test(value) ? "sbd:1" : undefined;
};

async function firecrawlRequest(path, body) {
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (!apiKey) throw new Error("FIRECRAWL_API_KEY is not configured.");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FIRECRAWL_TIMEOUT_MS);
  try {
    const response = await fetch(`${FIRECRAWL_API_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      const detail = cleanText(payload.error || payload.message || `HTTP ${response.status}`, 300);
      throw new Error(`Firecrawl request failed: ${detail}`);
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Firecrawl request timed out.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

const normalizeFirecrawlResult = (item, fallbackUrl = "") => {
  if (!item || typeof item !== "object") return null;
  const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const url = [metadata.url, item.url, metadata.sourceURL, fallbackUrl].find(isPublicHttpUrl);
  const excerpt = cleanText(item.markdown || item.summary || item.text || item.content || item.snippet || item.description);
  const description = cleanText(metadata.description || item.description || item.snippet, 1_000);
  const title = cleanText(metadata.title || item.title || (url ? new URL(url).hostname : "Web source"), 300);
  const publishedAt = cleanText(item.date || metadata.publishedTime || metadata.ogDate || metadata.modifiedTime, 100);
  if (!url || excerpt.length < 40 || Number(metadata.statusCode) >= 400 || metadata.error) return null;
  if (BLOCKED_PAGE_PATTERN.test(`${title} ${description} ${excerpt.slice(0, 500)}`)) return null;
  return { title, url, description, excerpt, ...(publishedAt ? { publishedAt } : {}) };
};

export const needsFreshResearch = (prompt) => {
  const value = String(prompt || "");
  return FRESHNESS_PATTERN.test(value)
    || DATE_PATTERN.test(value)
    || SEARCH_INTENT_PATTERN.test(value)
    || extractPublicUrls(value).length > 0;
};

export async function searchWeb(query) {
  const timeFilter = getTimeFilter(query);
  const payload = await firecrawlRequest("/search", {
    query: cleanText(query, 500),
    limit: MAX_RESULTS,
    sources: [{ type: "web", ...(timeFilter ? { tbs: timeFilter } : {}) }],
    safe: true,
    timeout: 45_000,
    ignoreInvalidURLs: true,
    scrapeOptions: {
      formats: [{ type: "markdown" }],
      onlyMainContent: true,
      maxAge: 0,
      timeout: 35_000,
      removeBase64Images: true,
      blockAds: true
    }
  });
  const data = payload.data;
  const results = Array.isArray(data) ? data : [...(data?.web || []), ...(data?.news || [])];
  return results.map((item) => normalizeFirecrawlResult(item)).filter(Boolean);
}

export async function scrapeWebPage(url) {
  if (!isPublicHttpUrl(url)) throw new Error("Only public HTTP or HTTPS URLs can be scraped.");
  const payload = await firecrawlRequest("/scrape", {
    url,
    formats: [{ type: "markdown" }],
    onlyMainContent: true,
    maxAge: 0,
    timeout: 45_000,
    removeBase64Images: true,
    blockAds: true
  });
  return normalizeFirecrawlResult(payload.data, url);
}

const finalizeResearch = (query, collectedSources) => {
  const sources = [];
  const seen = new Set();
  for (const source of collectedSources) {
    if (!source) continue;
    const canonicalUrl = new URL(source.url);
    canonicalUrl.hash = "";
    const key = canonicalUrl.href;
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({ ...source, url: key });
    if (sources.length >= MAX_RESULTS) break;
  }
  const domains = new Set(sources.map((source) => sourceDomain(source.url)));
  return {
    query,
    provider: "firecrawl",
    retrievedAt: new Date().toISOString(),
    status: sources.length ? "completed" : "unavailable",
    verified: domains.size >= 2,
    verification: domains.size >= 2
      ? `Cross-checked against ${domains.size} distinct source domains.`
      : "Fewer than two distinct source domains were available.",
    sources
  };
};

export async function researchWeb(query) {
  const directUrls = extractPublicUrls(query);
  const operations = directUrls.map((url) => scrapeWebPage(url));
  if (!directUrls.length || SEARCH_INTENT_PATTERN.test(query)) operations.push(searchWeb(query));

  try {
    const results = await Promise.allSettled(operations);
    const sources = results.flatMap((result) => {
      if (result.status !== "fulfilled") return [];
      return Array.isArray(result.value) ? result.value : [result.value];
    });
    if (!sources.length) {
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    }
    return finalizeResearch(query, sources);
  } catch (error) {
    return {
      query,
      provider: "firecrawl",
      retrievedAt: new Date().toISOString(),
      status: "unavailable",
      verified: false,
      verification: `Live Firecrawl research failed: ${cleanText(error.message, 300)}`,
      sources: []
    };
  }
}