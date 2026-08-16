-- The backend derives the stored state authenticator with HMAC-SHA256 using its
-- encryption key. Only the anonymous server callback client needs these RPCs.

revoke all on function public.read_studio_supabase_oauth_transaction(text) from authenticated;
revoke all on function public.complete_studio_supabase_oauth_transaction(text, text, text, timestamptz) from authenticated;

comment on function public.read_studio_supabase_oauth_transaction(text) is
  'Reads an unexpired encrypted PKCE transaction using a server-keyed one-time state authenticator.';