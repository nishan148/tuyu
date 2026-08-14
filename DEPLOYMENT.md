# Secure Vercel deployment

The Supabase project URL and publishable browser key are compiled into the app. They are intentionally public identifiers and are protected by Supabase Auth and Row Level Security. No browser environment variables are required.

## One-click import

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu&env=SUPABASE_SERVICE_ROLE_KEY,DODO_PAYMENTS_API_KEY,DODO_PAYMENTS_WEBHOOK_KEY,DEEPSEEK_API_KEY&envDescription=Four%20server-only%20secrets%20required%20for%20MythMind.%20Never%20prefix%20them%20with%20VITE_.&envLink=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu%2Fblob%2Fmain%2F.env.example)

Vercel reads `vercel.json`, installs with `npm install`, builds with `npm run build`, publishes `dist`, and deploys the files in `api/` as Node.js functions.

## Required server-only values

| Variable | Value/source |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys. Keep server-only. |
| `DODO_PAYMENTS_API_KEY` | A newly rotated live Dodo API key. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Signing secret for the Dodo webhook endpoint. |
| `DEEPSEEK_API_KEY` | DeepSeek server key. |

Production defaults to Dodo `live_mode`, and checkout return URLs are derived from Vercel's HTTPS request headers. Set `DODO_PAYMENTS_ENVIRONMENT=test_mode` only with sandbox keys and products. `FIRECRAWL_API_KEY` and `COMPOSIO_API_KEY` are optional; their features remain unavailable until configured. Set `DEEPSEEK_MODEL=deepseek-chat` unless another supported model is required.

Never place service-role, Dodo, DeepSeek, Firecrawl, or Composio secrets in `VITE_*` variables. `.vercelignore` prevents local environment files from being uploaded.

## External provider configuration

Vercel cannot safely create these settings automatically:

1. Supabase Auth → URL Configuration: set the production Site URL and allow `<origin>/dashboard`.
2. Google Cloud OAuth: use `https://jtjavunnqvwlhwjbeyea.supabase.co/auth/v1/callback` as the authorized redirect URI.
3. Dodo webhook: send subscription lifecycle events to `<origin>/api/billing/webhook`.

## Verification

- `GET /api/health` reports boolean readiness only and never returns secret values.
- `GET /api/billing/plans` returns `401` JSON while signed out.
- `npm run check` runs lint and a production build locally.
- `npm run check:production` validates required local server variables without printing them.