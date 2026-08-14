const required = (name) => {
  const value = import.meta.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

export const env = Object.freeze({
  supabaseUrl: required("VITE_SUPABASE_URL"),
  supabasePublishableKey: required("VITE_SUPABASE_PUBLISHABLE_KEY"),
  isProduction: import.meta.env.PROD
});