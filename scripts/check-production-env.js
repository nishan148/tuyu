import { config } from "dotenv";
import { PAID_PLANS } from "../server/billing-plans.js";

config({ path: ".env.local", quiet: true });

const required = [
  "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "DODO_PAYMENTS_API_KEY", "DODO_PAYMENTS_WEBHOOK_KEY", "DODO_PAYMENTS_ENVIRONMENT",
  "APP_URL", "DEEPSEEK_API_KEY"
];
const optional = ["FIRECRAWL_API_KEY", "COMPOSIO_API_KEY"];
const missing = required.filter((name) => !process.env[name]?.trim());
const failures = [];
if (missing.length) failures.push(`Missing required variables: ${missing.join(", ")}`);
if (process.env.DODO_PAYMENTS_ENVIRONMENT && !["test_mode", "live_mode"].includes(process.env.DODO_PAYMENTS_ENVIRONMENT)) failures.push("DODO_PAYMENTS_ENVIRONMENT must be test_mode or live_mode.");
try { if (new URL(process.env.APP_URL).protocol !== "https:") failures.push("APP_URL must use HTTPS."); }
catch { failures.push("APP_URL must be a valid absolute URL."); }
if (!process.env.VITE_SUPABASE_URL?.startsWith("https://")) failures.push("VITE_SUPABASE_URL must use HTTPS.");
if (PAID_PLANS.some((plan) => !/^pdt_[A-Za-z0-9]+$/.test(plan.productId))) failures.push("One or more Dodo product IDs are invalid.");

if (failures.length) {
  console.error(`Production configuration is not ready:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`Production configuration is complete (${process.env.DODO_PAYMENTS_ENVIRONMENT}; ${PAID_PLANS.length} Dodo products).`);
const unavailableOptional = optional.filter((name) => !process.env[name]?.trim());
if (unavailableOptional.length) console.warn(`Optional integrations disabled: ${unavailableOptional.join(", ")}.`);