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
    path: `/${event.path.split("/").slice(3).join("/")}`,
    headers: event.headers,
    query: event.queryStringParameters || {},
    body: event.body ? JSON.parse(event.body) : {},
    protocol: event.headers["x-forwarded-proto"] || "https",
    get(name) { return event.headers[name.toLowerCase()]; }
  };
  return apiHandler(request, response);
}