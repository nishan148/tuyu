import { supabaseApiHandler } from "../../server/supabase-api-handler.js";

export async function handler(event) {
  let result;
  let statusCode = 200;
  const response = {
    status(code) { statusCode = code; return this; },
    json(payload) { result = { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }; return result; },
    redirect(code, location) { result = { statusCode: code, headers: { Location: location }, body: "" }; return result; }
  };
  const url = new URL(event.rawUrl);
  const request = {
    method: event.httpMethod, url: event.rawUrl, originalUrl: event.rawUrl,
    headers: event.headers, query: Object.fromEntries(url.searchParams),
    body: event.body ? JSON.parse(event.body) : {}, protocol: event.headers["x-forwarded-proto"] || "https",
    get(name) { return event.headers[name.toLowerCase()]; }
  };
  await supabaseApiHandler(request, response);
  return result;
}
