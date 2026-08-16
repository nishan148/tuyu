import { config } from "dotenv";
import { PAID_PLANS } from "../server/billing-plans.js";

config({ path: ".env.local", quiet: true });

const required = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_OAUTH_CLIENT_ID", "SUPABASE_OAUTH_CLIENT_SECRET", "SUPABASE_OAUTH_ENCRYPTION_KEY",
  "DODO_PAYMENTS_API_KEY", "DODO_PAYMENTS_WEBHOOK_KEY", "DEEPSEEK_API_KEY"
];
const optional = ["FIRECRAWL_API_KEY", "COMPOSIO_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"];
const missing = required.filter((name) => !process.env[name]?.trim());
const failures = [];
if (missing.length) failures.push(`Missing required variables: ${missing.join(", ")}`);
if (process.env.DODO_PAYMENTS_ENVIRONMENT && !["test_mode", "live_mode"].includes(process.env.DODO_PAYMENTS_ENVIRONMENT)) failures.push("DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode.");
if (process.env.DEEPSEEK_BASE_URL && process.env.DEEPSEEK_BASE_URL !== "https://api.deepseek.com/v1") failures.push("DEEPSEEK_BASE_URL must be https://api.deepseek.com/v1.");
if (process.env.DEEPSEEK_MODEL && process.env.DEEPSEEK_MODEL !== "deepseek-chat") failures.push("DEEPSEEK_MODEL must be deepseek-chat.");
if (process.env.SUPABASE_OAUTH_ENCRYPTION_KEY && Buffer.from(process.env.SUPABASE_OAUTH_ENCRYPTION_KEY, "base64").length !== 32) failures.push("SUPABASE_OAUTH_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
if (process.env.SUPABASE_OAUTH_REDIRECT_URI && !/^https:\/\//.test(process.env.SUPABASE_OAUTH_REDIRECT_URI)) failures.push("SUPABASE_OAUTH_REDIRECT_URI must use HTTPS in production.");
if (PAID_PLANS.some((plan) => !/^pdt_[A-Za-z0-9]+$/.test(plan.productId))) failures.push("One or more Dodo product IDs are invalid.");

if (failures.length) {
  console.error(`Production configuration is not ready:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`Production configuration is complete (${process.env.DODO_PAYMENTS_ENVIRONMENT || "live_mode"}; ${PAID_PLANS.length} Dodo products).`);
const unavailableOptional = optional.filter((name) => !process.env[name]?.trim());
if (unavailableOptional.length) console.warn(`Optional integrations disabled: ${unavailableOptional.join(", ")}.`);