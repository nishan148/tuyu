import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  if (mode === "production") {
    const invalid = [];
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(env.VITE_SUPABASE_URL || "") || env.VITE_SUPABASE_URL?.includes("your-project")) invalid.push("VITE_SUPABASE_URL");
    if (!env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY.includes("your_key")) invalid.push("VITE_SUPABASE_PUBLISHABLE_KEY");
    if (invalid.length) throw new Error(`Production build blocked: configure real ${invalid.join(" and ")} values in the deployment environment.`);
  }

  return {
    appType: "spa",
    server: { port: 4173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: {
      target: "es2022",
      sourcemap: false,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            supabase: ["@supabase/supabase-js"]
          }
        }
      }
    }
  };
});