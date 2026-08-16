import { createClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./runtime-config.js";

const publicUrl = SUPABASE_URL;
const publicKey = SUPABASE_PUBLISHABLE_KEY;
const supabase = publicUrl && publicKey
  ? createClient(publicUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

export const accessTokenFromRequest = (req) => {
  const key = Object.keys(req.headers || {}).find((candidate) => candidate.toLowerCase() === "authorization");
  return (key ? req.headers[key] : "")?.match(/^Bearer\s+(.+)$/i)?.[1] || null;
};

export const userClientFromToken = (token) => {
  if (!publicUrl || !publicKey || !token) return null;
  return createClient(publicUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  });
};

export async function authenticateRequest(req) {
  const token = accessTokenFromRequest(req);
  if (!token || !supabase) return null;
  const { data, error } = await supabase.auth.getUser(token);
  return error ? null : data.user;
}