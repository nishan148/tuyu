import { billingApiHandler } from "../server/billing-api-handler.js";

export const config = { api: { bodyParser: false } };

const readBody = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length) return Buffer.concat(chunks).toString("utf8");
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  return req.body && typeof req.body === "object" ? JSON.stringify(req.body) : "";
};

export default async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  req.path = url.searchParams.get("billing_path") || url.pathname.replace(/^\/api\/billing/, "") || "/";
  const rawBody = await readBody(req);
  req.rawBody = rawBody;
  try { req.body = rawBody ? JSON.parse(rawBody) : {}; }
  catch { return res.status(400).json({ error: "Request body must be valid JSON." }); }
  return billingApiHandler(req, res);
}
