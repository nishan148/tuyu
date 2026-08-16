export const SUPABASE_URL = "https://jtjavunnqvwlhwjbeyea.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_PTNiHwpCbuqUpRV8HMLL0A_CTb9NnsB";

export const serverEnv = (name) => process.env[name]?.trim() || "";

export const deploymentReadiness = () => {
  const configured = (name) => Boolean(serverEnv(name));
  const billingMode = serverEnv("DODO_PAYMENTS_ENVIRONMENT") || "live_mode";
  const checks = {
    supabase: configured("SUPABASE_SERVICE_ROLE_KEY"),
    billing: configured("DODO_PAYMENTS_API_KEY") && configured("DODO_PAYMENTS_WEBHOOK_KEY") && ["test_mode", "live_mode"].includes(billingMode),
    ai: configured("DEEPSEEK_API_KEY"),
    imageGeneration: configured("CLOUDFLARE_ACCOUNT_ID") && configured("CLOUDFLARE_API_TOKEN"),
    research: configured("FIRECRAWL_API_KEY"),
    integrations: configured("COMPOSIO_API_KEY"),
    studioSupabase: configured("SUPABASE_OAUTH_CLIENT_ID") && configured("SUPABASE_OAUTH_CLIENT_SECRET") && configured("SUPABASE_OAUTH_ENCRYPTION_KEY")
  };
  return { ready: checks.supabase && checks.billing && checks.ai, checks, billingMode };
};