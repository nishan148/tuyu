import { agentApiHandler } from "../../server/agent-api-handler.js";

const responseAdapter = () => {
  let statusCode = 200;
  let responsePayload;
  return {
    response: {
      status(code) { statusCode = code; return this; },
      json(payload) { responsePayload = payload; return this; }
    },
    result() {
      return { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(responsePayload) };
    }
  };
};

export async function handler(event) {
  const adapter = responseAdapter();
  const request = {
    method: event.httpMethod,
    url: event.rawUrl,
    path: new URL(event.rawUrl).pathname.replace(/^\/.netlify\/functions\/agent/, "") || "/",
    headers: event.headers,
    query: event.queryStringParameters || {},
    body: event.body ? JSON.parse(event.body) : {}
  };
  await agentApiHandler(request, adapter.response);
  return adapter.result();
}