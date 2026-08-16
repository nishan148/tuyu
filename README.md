### Dodo Payments billing

Billing is workspace-based and uses the products configured in `server/billing-plans.js`. Set these **server-only** variables in Vercel/Netlify (and `.env.local` for local API testing):

```env
DODO_PAYMENTS_API_KEY=...
DODO_PAYMENTS_WEBHOOK_KEY=whsec_...
DODO_PAYMENTS_ENVIRONMENT=live_mode
SUPABASE_SERVICE_ROLE_KEY=...
```

Configure the Dodo webhook URL as:

```text
https://mythmind.co/api/billing/webhook
```

Subscribe it to subscription lifecycle events (active, renewed, updated/plan changed, paused, cancelled, expired, and failed). The handler verifies the Standard Webhooks signature against the untouched request body, records event IDs for idempotency, updates the workspace subscription, and resets the appropriate daily/monthly credit allowance.

Use `test_mode` with sandbox keys/products. Change to `live_mode` only after replacing them with live Dodo keys and live product IDs.

### Vercel production deployment

1. Import the repository into Vercel with Framework Preset **Vite**. `vercel.json` already sets the build command, `dist` output, serverless API duration, SPA rewrites, immutable asset caching, and no-store API caching.
2. Add every variable from `.env.example` to **Project Settings → Environment Variables**. Secret variables must never use a `VITE_` prefix. Use a separate Vercel test project with `vercel.env.test.example` for `tuyujh.vercel.app`, and a final project with `vercel.env.production.example` for `mythmind.co`; aliases on one project cannot have different test/live variables.
3. Run `npm run check:production` locally with a complete `.env.local` before deploying. This checks variable presence, Dodo mode, and product ID shape without printing secrets.
4. In Dodo, set the production webhook to `https://mythmind.co/api/billing/webhook`. Ensure the API key, webhook signing key, environment mode, and product IDs all belong to the same Dodo environment.
5. In Supabase Auth URL Configuration, set the Site URL to `https://mythmind.co` and allow the production/preview callback URLs you use. In the Supabase organization OAuth App, register both exact Management API callbacks: `https://tuyujh.vercel.app/api/supabase/callback` and `https://mythmind.co/api/supabase/callback`.
6. Deploy, then test sign-up, Free credit provisioning, each hosted checkout, webhook activation, billing portal, cancellation, and renewal using a real production account.

The publishable key is not needed for the current hosted-checkout integration. Checkout and the customer portal are created by the authenticated server endpoint so the secret API key never reaches the browser.

> Security: rotate any API key or webhook secret that has been pasted into chat or another shared channel before production deployment.

# MythMind

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu&env=SUPABASE_SERVICE_ROLE_KEY,SUPABASE_OAUTH_CLIENT_ID,SUPABASE_OAUTH_CLIENT_SECRET,SUPABASE_OAUTH_REDIRECT_URI,SUPABASE_OAUTH_ENCRYPTION_KEY,DODO_PAYMENTS_API_KEY,DODO_PAYMENTS_WEBHOOK_KEY,GOROUTER_API_KEY,COMPOSIO_API_KEY&envDescription=Server-only%20secrets%20required%20for%20MythMind.%20Never%20prefix%20them%20with%20VITE_.&envLink=https%3A%2F%2Fgithub.com%2Fnishan148%2Ftuyu%2Fblob%2Fmain%2F.env.example)

See [DEPLOYMENT.md](./DEPLOYMENT.md) for secure one-click Vercel setup, required secrets, OAuth callbacks, and production verification.

## GoRouter chat, web research, and integrations

Dashboard chat, chat follow-ups, Studio generation, and Studio project follow-ups run through the authenticated `/api/agent/chat` server gateway. The gateway calls GoRouter's Anthropic Messages endpoint with `claude-opus-5`, rate-limits each authenticated user, offers tools only from the signed-in user's active Composio connections, executes selected tools with that user's Supabase UUID, and returns the final response to the dashboard. Studio follow-ups include a bounded snapshot of the current project source so revisions preserve existing work. Freshness-sensitive requests continue to use Firecrawl evidence.

The `/integrations` workspace route exposes the live Composio toolkit catalog, per-user OAuth connections, connection status, read-only connection tests, and disconnect controls. Provider keys are never bundled into browser assets.

### Studio full-stack Supabase builds

Studio website, app, and web-game requests produce downloadable Vite projects rather than standalone HTML files. Each project includes authored `src/` files, a Supabase client, an environment template, setup documentation, and an optional RLS-first migration under `supabase/migrations/`.

Users connect their own Supabase account through MythMind's native Supabase OAuth app from Studio, see the connected account, and select one of the projects returned by the Supabase Management API. When the connected account has no projects, Studio can list that account's organizations and create a project without retaining its database password. Users can then explicitly review and apply a generated migration. MythMind stores the selected non-secret project reference on the Studio project and stores OAuth tokens separately as AES-256-GCM ciphertext in server-only tables. On every generation or migration request, the server revalidates the project against the signed-in user's workspace-scoped Supabase connection. OAuth tokens and privileged keys are never sent to the browser; only the selected project's public URL and publishable key are placed in the generated project's `.env.example`.

### Local development

1. Copy `.env.example` to `.env.local`.
2. Set the server-only `GOROUTER_API_KEY`, `GOROUTER_BASE_URL=https://gorouter.app/v1`, `GOROUTER_MODEL=claude-opus-5`, `COMPOSIO_API_KEY`, `FIRECRAWL_API_KEY`, billing keys, Supabase service-role key, and the `SUPABASE_OAUTH_*` values documented in `.env.example`.
3. Run `npm install`.
4. Run `npm run dev` to start the protected agent/integration APIs and Vite together on `http://127.0.0.1:4173`.
5. Sign in, open **More → Integrations**, connect an app, and use it from chat. To build with a backend, open Studio, choose the database button, connect Supabase through OAuth, then select or create a project.

For Vercel or Netlify, configure `GOROUTER_API_KEY`, `GOROUTER_BASE_URL`, `GOROUTER_MODEL`, `COMPOSIO_API_KEY`, `FIRECRAWL_API_KEY`, billing keys and product IDs, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_OAUTH_CLIENT_ID`, `SUPABASE_OAUTH_CLIENT_SECRET`, `SUPABASE_OAUTH_REDIRECT_URI`, and `SUPABASE_OAUTH_ENCRYPTION_KEY` in the provider's encrypted environment settings. Use the test callback for `tuyujh.vercel.app` and the production callback for `mythmind.co`; both environments share the OAuth client and encryption key. Never use a `VITE_` prefix for secrets.

Production-oriented, route-split frontend for the MythMind global agentic AI product.

## Architecture

- `src/pages/landing` — public narrative experience and particle system
- `src/pages/dashboard` — agentic workspace, route state, composer, and agent field
- `src/components/auth` — reusable authentication interface
- `src/services` — application-facing service boundary
- `src/lib` — third-party client initialization
- `src/config` — validated public runtime configuration
- `src/styles` — global tokens and accessibility defaults

Routes are lazy-loaded so dashboard code is not shipped in the landing bundle until needed.

## Local development

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open `http://127.0.0.1:4173` or `/dashboard`.

## Security model

- The fixed Supabase URL and **publishable** key are public client identifiers; authorization is enforced with Auth and RLS. No browser environment setup is required.
- Never expose a Supabase service-role key, LLM provider key, or other privileged secret in this repository or a support conversation.
- Production LLM calls must go through an authenticated server/Edge Function that validates the JWT, rate limits requests, enforces workspace authorization, and records auditable usage.
- Supabase tables must use Row Level Security with tenant/user ownership policies. Browser authentication alone is not authorization.
- Netlify and Vercel configurations provide SPA rewrites, clickjacking protection, MIME protection, permissions restrictions, and a strict CSP.
- OAuth callback URLs must be allowlisted in Supabase for every deployment environment.
- The built-in rate limiter is process-local. Multi-instance production deployments should replace it with a shared Redis, database, or gateway-backed limiter.

## Production checklist

1. Configure `.env.local` or deployment secrets from `.env.example`.
2. Enable and test Supabase RLS for every application table.
3. Configure custom SMTP, CAPTCHA, MFA, password policy, and OAuth consent for production.
4. Verify the protected model gateway, shared production rate limiting, and provider spending limits.
5. Add observability, Sentry-equivalent error reporting, rate limiting, retention policy, and audit events.
6. Run `npm run check` in CI before deployment.

## Build

```bash
npm run check
npm run preview
```