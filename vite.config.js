import { defineConfig } from "vite";

export default defineConfig({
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
});