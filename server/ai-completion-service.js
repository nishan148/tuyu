import { serverEnv } from "./runtime-config.js";

const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
const DEFAULT_MODEL = "deepseek-chat";
// Leave room for the 60-second Vercel function limit to return an actionable error.
const REQUEST_TIMEOUT_MS = 55_000;

const normalizeBaseUrl = (value) => String(value || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");

export const getAiProviderConfig = () => ({
  provider: "DeepSeek",
  baseUrl: normalizeBaseUrl(serverEnv("DEEPSEEK_BASE_URL")),
  endpoint: `${normalizeBaseUrl(serverEnv("DEEPSEEK_BASE_URL"))}/chat/completions`,
  model: serverEnv("DEEPSEEK_MODEL") || DEFAULT_MODEL,
  apiKey: serverEnv("DEEPSEEK_API_KEY")
});

const readError = async (response) => {
  const payload = await response.json().catch(() => ({}));
  const message = payload.error?.message || payload.message || `DeepSeek request failed with status ${response.status}.`;
  const requestId = response.headers.get("x-request-id") || response.headers.get("request-id");
  return requestId ? `${message} (request ID: ${requestId})` : message;
};

const normalizeToolCalls = (toolCalls) => (Array.isArray(toolCalls) ? toolCalls : []).map((call) => ({
  id: String(call?.id || crypto.randomUUID()),
  type: "function",
  function: {
    name: String(call?.function?.name || ""),
    arguments: typeof call?.function?.arguments === "string"
      ? call.function.arguments
      : JSON.stringify(call?.function?.arguments || {})
  }
})).filter((call) => call.function.name);

export async function createChatCompletion({ messages, tools = [], toolChoice = "auto", temperature = 0.2, maxTokens = 4096 }) {
  const config = getAiProviderConfig();
  if (!config.apiKey) throw new Error("DEEPSEEK_API_KEY is not configured on the server.");
  if (config.baseUrl !== DEFAULT_BASE_URL) throw new Error(`DEEPSEEK_BASE_URL must be ${DEFAULT_BASE_URL}.`);
  if (config.model !== DEFAULT_MODEL) throw new Error(`DEEPSEEK_MODEL must be ${DEFAULT_MODEL}.`);

  let response;
  try {
    response = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        ...(tools.length ? { tools, tool_choice: toolChoice } : {}),
        temperature,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    console.error("DeepSeek request could not be completed", error?.name || "Error", error?.message || "");
    throw Object.assign(new Error("DeepSeek could not be reached. Check the server deployment and try again."), { statusCode: 502 });
  }
  if (!response.ok) throw new Error(await readError(response));

  const payload = await response.json();
  const source = payload.choices?.[0]?.message;
  if (!source) throw new Error("DeepSeek returned an empty Chat Completions response.");
  const toolCalls = normalizeToolCalls(source.tool_calls);
  const content = typeof source.content === "string" ? source.content : "";
  if (!content && !toolCalls.length) throw new Error(`${config.model} returned neither content nor tool calls.`);
  return { role: "assistant", content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
}

export const AI_MODEL = DEFAULT_MODEL;