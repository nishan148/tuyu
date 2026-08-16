import { config } from "dotenv";

const envPath = process.argv.find((value, index) => index > 1 && !value.startsWith("--")) || ".env.local";
const complete = process.argv.includes("--complete");
config({ path: envPath, quiet: true, override: true });

const { PAID_PLANS } = await import("../server/billing-plans.js");

const required = [
  "APP_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_OAUTH_CLIENT_ID", "SUPABASE_OAUTH_CLIENT_SECRET", "SUPABASE_OAUTH_ENCRYPTION_KEY",
  "SUPABASE_OAUTH_REDIRECT_URI", "DODO_PAYMENTS_API_KEY", "DODO_PAYMENTS_WEBHOOK_KEY",
  "DODO_PAYMENTS_ENVIRONMENT",
  "DODO_PRODUCT_HUSTLER_ID", "DODO_PRODUCT_PRO_ID", "DODO_PRODUCT_TEAM_ID", "DODO_PRODUCT_STARTUP_ID",
  "GOROUTER_API_KEY"
];
const optional = ["FIRECRAWL_API_KEY", "COMPOSIO_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"];
if (complete) required.push(...optional);
const placeholder = /^(?:replace_with_|REQUIRED_REPLACE_WITH_|pdt_(?:your|test)_)/i;
const missing = required.filter((name) => !process.env[name]?.trim() || placeholder.test(process.env[name].trim()));
const failures = [];
if (missing.length) failures.push(`Missing required variables: ${missing.join(", ")}`);
if (process.env.DODO_PAYMENTS_ENVIRONMENT && !["test_mode", "live_mode"].includes(process.env.DODO_PAYMENTS_ENVIRONMENT)) failures.push("DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode.");
if (process.env.APP_URL === "https://tuyujh.vercel.app" && process.env.DODO_PAYMENTS_ENVIRONMENT !== "test_mode") failures.push("tuyujh.vercel.app must use DODO_PAYMENTS_ENVIRONMENT=test_mode.");
if (process.env.APP_URL === "https://mythmind.co" && process.env.DODO_PAYMENTS_ENVIRONMENT !== "live_mode") failures.push("mythmind.co must use DODO_PAYMENTS_ENVIRONMENT=live_mode.");
if (process.env.GOROUTER_BASE_URL && process.env.GOROUTER_BASE_URL !== "https://gorouter.app/v1") failures.push("GOROUTER_BASE_URL must be https://gorouter.app/v1.");
if (process.env.GOROUTER_MODEL && process.env.GOROUTER_MODEL !== "claude-opus-5") failures.push("GOROUTER_MODEL must be claude-opus-5.");
if (process.env.SUPABASE_OAUTH_ENCRYPTION_KEY && Buffer.from(process.env.SUPABASE_OAUTH_ENCRYPTION_KEY, "base64").length !== 32) failures.push("SUPABASE_OAUTH_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
if (process.env.APP_URL && !/^https:\/\/[^/]+$/.test(process.env.APP_URL)) failures.push("APP_URL must be an HTTPS origin without a path.");
if (process.env.SUPABASE_OAUTH_REDIRECT_URI && !/^https:\/\/[^/]+\/api\/supabase\/callback$/.test(process.env.SUPABASE_OAUTH_REDIRECT_URI)) failures.push("SUPABASE_OAUTH_REDIRECT_URI must be an exact HTTPS /api/supabase/callback URL.");
if (process.env.APP_URL && process.env.SUPABASE_OAUTH_REDIRECT_URI && new URL(process.env.APP_URL).origin !== new URL(process.env.SUPABASE_OAUTH_REDIRECT_URI).origin) failures.push("APP_URL and SUPABASE_OAUTH_REDIRECT_URI must use the same deployment origin.");
if (PAID_PLANS.some((plan) => !placeholder.test(plan.productId) && !/^pdt_[A-Za-z0-9]+$/.test(plan.productId))) failures.push("One or more Dodo product IDs are invalid.");

if (failures.length) {
  console.error(`Production configuration is not ready:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`Deployment configuration is complete for ${new URL(process.env.APP_URL).origin} (${process.env.DODO_PAYMENTS_ENVIRONMENT || "live_mode"}; ${PAID_PLANS.length} Dodo products).`);
const unavailableOptional = optional.filter((name) => !process.env[name]?.trim());
if (!complete && unavailableOptional.length) console.warn(`Optional integrations disabled: ${unavailableOptional.join(", ")}. Run with --complete to require every integration.`);