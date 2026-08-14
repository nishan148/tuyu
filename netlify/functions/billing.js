import { billingApiHandler } from "../../server/billing-api-handler.js";

export async function handler(event) {
  let statusCode = 200; let result;
  const response = { status(code) { statusCode = code; return this; }, json(payload) { result = { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }; return result; } };
  const request = { method: event.httpMethod, url: event.rawUrl, path: `/${event.path.split("/").slice(3).join("/")}`, headers: event.headers, query: event.queryStringParameters || {}, rawBody: event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "", protocol: event.headers["x-forwarded-proto"] || "https", get(name) { return event.headers[name.toLowerCase()]; } };
  request.body = request.rawBody ? JSON.parse(request.rawBody) : {};
  await billingApiHandler(request, response);
  return result;
}
