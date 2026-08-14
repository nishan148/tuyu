const API_URL = "https://api.deepseek.com/chat/completions";
const DEFAULT_MODEL = "deepseek-chat";

const readError = async (response) => {
  const payload = await response.json().catch(() => ({}));
  return payload.error?.message || payload.message || `DeepSeek request failed with status ${response.status}.`;
};

export async function createDeepSeekCompletion({ messages, tools = [], toolChoice = "auto" }) {
  if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is not configured on the server.");
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL || DEFAULT_MODEL,
      messages,
      ...(tools.length ? { tools, tool_choice: toolChoice } : {}),
      temperature: 0.2,
      max_tokens: 4096
    }),
    signal: AbortSignal.timeout(90_000)
  });
  if (!response.ok) throw new Error(await readError(response));
  const payload = await response.json();
  const message = payload.choices?.[0]?.message;
  if (!message) throw new Error("DeepSeek returned an empty response.");
  return message;
}