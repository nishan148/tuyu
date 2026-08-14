import { createClient } from "@supabase/supabase-js";

const publicUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = publicUrl && publicKey
  ? createClient(publicUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

export const accessTokenFromRequest = (req) => req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] || null;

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