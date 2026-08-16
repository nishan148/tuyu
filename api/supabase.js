import { supabaseApiHandler } from "../server/supabase-api-handler.js";

export default function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  req.query ||= Object.fromEntries(url.searchParams);
  return supabaseApiHandler(req, res);
}
