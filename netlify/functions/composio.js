import { apiHandler } from "../../server/api-handler.js";

const responseAdapter = () => {
  let statusCode = 200;
  return {
    response: {
      status(code) { statusCode = code; return this; },
      json(payload) { return { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }; }
    }
  };
};

export async function handler(event) {
  const { response } = responseAdapter();
  const request = {
    method: event.httpMethod,
    url: event.rawUrl,
    path: new URL(event.rawUrl).pathname,
    headers: event.headers,
    query: event.queryStringParameters || {},
    body: event.body ? JSON.parse(event.body) : {},
    protocol: event.headers["x-forwarded-proto"] || "https",
    get(name) {
      const key = Object.keys(event.headers || {}).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
      return key ? event.headers[key] : undefined;
    }
  };
  return apiHandler(request, response);
}