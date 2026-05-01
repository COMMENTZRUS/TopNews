import { defineConfig } from "vite";
// import react from "@vitejs/plugin-react";
import reactRefresh from "@vitejs/plugin-react-refresh";
import Pages from "vite-plugin-pages";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// https://vite.dev/config/
export default defineConfig({
  // Allow NEXT_PUBLIC_* so Vercel can use the same Privy var name as Next.js projects.
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  define: {
    /** Bust cache for `public/denizen-hub-logo.png` when the deployed commit changes (set by Vercel/GitHub Actions). */
    __GIT_COMMIT__: JSON.stringify(
      process.env.VERCEL_GIT_COMMIT_SHA ??
        process.env.CF_PAGES_COMMIT_SHA ??
        process.env.GITHUB_SHA ??
        "",
    ),
  },
  plugins: [reactRefresh(), Pages(), nodePolyfills()],
  base: '/',
  build: {
    outDir: 'dist', // Ensure the output directory is correct
  },
});
// vite.config.js
