import { serverEnv } from "./runtime-config.js";

const DEFAULT_BASE_URL = "https://gorouter.app/v1";
const DEFAULT_MODEL = "claude-opus-5";
const ANTHROPIC_VERSION = "2023-06-01";
// Leave room for the 60-second Vercel function limit to return an actionable error.
const REQUEST_TIMEOUT_MS = 55_000;

const normalizeBaseUrl = (value) => String(value || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");

export const getAiProviderConfig = () => ({
  provider: "GoRouter",
  baseUrl: normalizeBaseUrl(serverEnv("GOROUTER_BASE_URL")),
  endpoint: `${normalizeBaseUrl(serverEnv("GOROUTER_BASE_URL"))}/messages`,
  model: serverEnv("GOROUTER_MODEL") || DEFAULT_MODEL,
  apiKey: serverEnv("GOROUTER_API_KEY")
});

const readError = async (response) => {
  const payload = await response.json().catch(() => ({}));
  const message = payload.error?.message || payload.message || `GoRouter request failed with status ${response.status}.`;
  const requestId = response.headers.get("request-id") || response.headers.get("x-request-id");
  return requestId ? `${message} (request ID: ${requestId})` : message;
};

const parseToolInput = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return {}; }
};

const appendMessage = (messages, role, content) => {
  if (!content.length) return;
  const previous = messages.at(-1);
  if (previous?.role === role) previous.content.push(...content);
  else messages.push({ role, content });
};

const anthropicRequestMessages = (messages) => {
  const system = [];
  const conversation = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message?.role === "system") {
      if (message.content) system.push(String(message.content));
      continue;
    }
    if (message?.role === "tool") {
      appendMessage(conversation, "user", [{ type: "tool_result", tool_use_id: String(message.tool_call_id || ""), content: String(message.content || "") }]);
      continue;
    }
    if (!["user", "assistant"].includes(message?.role)) continue;
    const content = [];
    if (message.content) content.push({ type: "text", text: String(message.content) });
    if (message.role === "assistant") {
      for (const call of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
        if (!call?.function?.name) continue;
        content.push({ type: "tool_use", id: String(call.id || crypto.randomUUID()), name: String(call.function.name), input: parseToolInput(call.function.arguments) });
      }
    }
    appendMessage(conversation, message.role, content);
  }
  return { system: system.join("\n\n"), messages: conversation };
};

const anthropicTools = (tools) => (Array.isArray(tools) ? tools : []).map((tool) => ({
  name: String(tool?.function?.name || ""),
  description: String(tool?.function?.description || ""),
  input_schema: tool?.function?.parameters || { type: "object", properties: {} }
})).filter((tool) => tool.name);

const anthropicToolChoice = (choice) => choice === "required" ? { type: "any" } : choice === "none" ? { type: "none" } : { type: "auto" };

export async function createChatCompletion({ messages, tools = [], toolChoice = "auto", temperature = 0.2, maxTokens = 4096 }) {
  const config = getAiProviderConfig();
  if (!config.apiKey) throw new Error("GOROUTER_API_KEY is not configured on the server.");
  if (config.baseUrl !== DEFAULT_BASE_URL) throw new Error(`GOROUTER_BASE_URL must be ${DEFAULT_BASE_URL}.`);
  if (config.model !== DEFAULT_MODEL) throw new Error(`GOROUTER_MODEL must be ${DEFAULT_MODEL}.`);
  const request = anthropicRequestMessages(messages);
  const requestTools = anthropicTools(tools);

  let response;
  try {
    response = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": ANTHROPIC_VERSION
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: maxTokens,
        messages: request.messages,
        ...(request.system ? { system: request.system } : {}),
        ...(requestTools.length ? { tools: requestTools, tool_choice: anthropicToolChoice(toolChoice) } : {}),
        temperature
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    console.error("GoRouter request could not be completed", error?.name || "Error", error?.message || "");
    throw Object.assign(new Error("GoRouter could not be reached. Check the server deployment and try again."), { statusCode: 502 });
  }
  if (!response.ok) throw Object.assign(new Error(await readError(response)), { statusCode: response.status === 429 ? 429 : 502 });

  const payload = await response.json();
  const blocks = Array.isArray(payload.content) ? payload.content : [];
  const content = blocks.filter((block) => block?.type === "text").map((block) => block.text || "").join("").trim();
  const toolCalls = blocks.filter((block) => block?.type === "tool_use" && block.name).map((block) => ({
    id: String(block.id || crypto.randomUUID()),
    type: "function",
    function: { name: String(block.name), arguments: JSON.stringify(block.input || {}) }
  }));
  if (!content && !toolCalls.length) throw new Error(`${config.model} returned neither content nor tool calls.`);
  return { role: "assistant", content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
}

export const AI_MODEL = DEFAULT_MODEL;