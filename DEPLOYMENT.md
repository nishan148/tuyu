# Secure Vercel deployment

The Supabase project URL and publishable browser key are compiled into the app. They are intentionally public identifiers and are protected by Supabase Auth and Row Level Security. No browser environment variables are required.

## One-click import

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu&env=SUPABASE_SERVICE_ROLE_KEY,SUPABASE_OAUTH_CLIENT_ID,SUPABASE_OAUTH_CLIENT_SECRET,SUPABASE_OAUTH_REDIRECT_URI,SUPABASE_OAUTH_ENCRYPTION_KEY,DODO_PAYMENTS_API_KEY,DODO_PAYMENTS_WEBHOOK_KEY,DEEPSEEK_API_KEY,COMPOSIO_API_KEY,CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN&envDescription=Server-only%20secrets%20required%20for%20MythMind.%20Never%20prefix%20them%20with%20VITE_.&envLink=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu%2Fblob%2Fmain%2F.env.example)

Vercel reads `vercel.json`, installs with `npm install`, builds with `npm run build`, publishes `dist`, and deploys the files in `api/` as Node.js functions.

## Required server-only values

| Variable | Value/source |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys. Keep server-only. |
| `SUPABASE_OAUTH_CLIENT_ID` | Client ID from your Supabase organization OAuth App. |
| `SUPABASE_OAUTH_CLIENT_SECRET` | Client secret from the same OAuth App. Keep server-only. |
| `SUPABASE_OAUTH_REDIRECT_URI` | Exact registered callback, normally `https://mythmind.co/api/supabase/callback`. |
| `SUPABASE_OAUTH_ENCRYPTION_KEY` | Base64-encoded 32-byte key used to encrypt OAuth and PKCE credentials at rest. |
| `DODO_PAYMENTS_API_KEY` | A newly rotated live Dodo API key. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Signing secret for the Dodo webhook endpoint. |
| `DEEPSEEK_API_KEY` | Official DeepSeek server API key. |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com/v1` |
| `DEEPSEEK_MODEL` | `deepseek-chat` |
| `COMPOSIO_API_KEY` | Composio project API key used for general connected-app integrations. |

Production defaults to Dodo `live_mode`, and checkout return URLs are derived from Vercel's HTTPS request headers. Set `DODO_PAYMENTS_ENVIRONMENT=test_mode` only with sandbox keys and products. `FIRECRAWL_API_KEY` is optional. `COMPOSIO_API_KEY` is required for general connected-app integrations. Studio's user-owned Supabase backend flow instead requires all `SUPABASE_OAUTH_*` values. The chat provider is locked to the official DeepSeek endpoint `https://api.deepseek.com/v1` and model `deepseek-chat`.

`SUPABASE_SERVICE_ROLE_KEY` remains required by MythMind's other trusted server workflows. Studio Supabase OAuth does not use it: encrypted credentials are persisted through workspace-scoped RPCs, and the callback is authorized with a server-keyed, expiring, one-time state authenticator.

Wynsa image generation uses Cloudflare Workers AI through the server-side REST API. Set `CLOUDFLARE_ACCOUNT_ID` and a scoped `CLOUDFLARE_API_TOKEN` with Workers AI run permission. The default model is `@cf/black-forest-labs/flux-2-klein-9b`, using a 1024px quality preset; override it with `CLOUDFLARE_AI_IMAGE_MODEL` when needed. Flux 2 models use the native multipart request format and are limited to the validated `@cf/black-forest-labs/flux-2-klein-9b` or `@cf/black-forest-labs/flux-2-dev` identifiers. These values must never be exposed as `VITE_*` variables.

Never place service-role, Dodo, DeepSeek, Firecrawl, or Composio secrets in `VITE_*` variables. Configure them in the Vercel or Netlify server environment settings for every deployment target. `.vercelignore` prevents local environment files from being uploaded.

## External provider configuration

Vercel cannot safely create these settings automatically:

1. Supabase Auth → URL Configuration: set the production Site URL and allow `<origin>/dashboard`.
2. Google Cloud OAuth: use `https://jtjavunnqvwlhwjbeyea.supabase.co/auth/v1/callback` as the authorized redirect URI.
3. Dodo webhook: send subscription lifecycle events to `<origin>/api/billing/webhook`.
4. Supabase organization OAuth Apps: create an app for MythMind and register the exact callback `<origin>/api/supabase/callback`. Put its client ID and secret in the deployment environment. Use a separate OAuth app/callback for localhost when testing locally.
   Configure these OAuth app scopes: Organizations Read, Projects Read and Write, Secrets Read, and Database Write. Existing connections must reconnect after scope changes.
5. Generate `SUPABASE_OAUTH_ENCRYPTION_KEY` with a cryptographically secure 32-byte random value encoded as base64. Keep it stable across deployments; rotating it requires users to reconnect.
6. Apply all SQL files in `supabase/migrations/`, including `202608160008_add_studio_supabase_backends.sql` through `202608160011_harden_native_supabase_oauth_callback.sql`, to the platform project before deploying the matching frontend.

## Verification

- `GET /api/health` reports boolean readiness only and never returns secret values.
- `GET /api/billing/plans` returns `401` JSON while signed out.
- In Studio, a signed-in user with integrations permission can connect Supabase, see the connected account, list only that connection's projects, create a project in an allowed organization when the account is empty, select it, generate a Vite ZIP, and apply a reviewed RLS migration.
- The platform data project is `mythmind` (`jtjavunnqvwlhwjbeyea`). The Studio Supabase table, RPC, and callback-hardening migrations must appear in its migration history before deploying this frontend.
- `npm run check` runs lint and a production build locally.
- `npm run check:production` validates required local server variables without printing them.