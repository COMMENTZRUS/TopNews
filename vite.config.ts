import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

/** Match production browser base in src/lib/apiBase.ts */
const apiTopNewsProxyTarget =
  process.env.VITE_DEV_PROXY_TARGET ?? "https://topnews-api-production.up.railway.app";

const apiCommentProtocolProxyTarget =
  process.env.VITE_COMMENT_PROTOCOL_DEV_PROXY ?? "http://localhost:3000";

const apiTopNewsProxy = {
  "/api/topnews": {
    target: apiTopNewsProxyTarget,
    changeOrigin: true,
    rewrite: (path: string) => {
      const stripped = path.replace(/^\/api\/topnews/, "");
      return stripped === "" ? "/" : stripped;
    },
  },
  "/api/comment-protocol": {
    target: apiCommentProtocolProxyTarget,
    changeOrigin: true,
    rewrite: (path: string) => {
      const stripped = path.replace(/^\/api\/comment-protocol/, "");
      return stripped === "" ? "/" : stripped;
    },
  },
};

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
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
  plugins: [react(), nodePolyfills()],
  base: "/",
  server: {
    proxy: apiTopNewsProxy,
    /** Avoid the full-screen HMR error overlay (dismiss / Esc); use the terminal / console instead. */
    hmr: { overlay: false },
  },
  preview: {
    proxy: apiTopNewsProxy,
  },
  esbuild: {
    /** Smaller prod bundles; dev keeps `console` for debugging. */
    drop: command === "build" ? ["console", "debugger"] : [],
    legalComments: "none",
  },
  build: {
    outDir: "dist",
    /** Let the entry chunk start sooner; Privy still loads as a normal module dependency. */
    modulePreload: {
      polyfill: true,
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => !String(dep).includes("privy"));
      },
    },
    /**
     * Co-locate Privy + styled-components in one chunk. Vite’s default split often emits a
     * standalone `styled-*.js`; under Firefox + MetaMask SES lockdown that chunk can throw
     * TDZ (`zt` / `Qe`) before the app mounts. Other `node_modules` use Rollup’s default chunking.
     */
    chunkSizeWarningLimit: 3200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@privy-io") || id.includes("styled-components")) {
            return "privy";
          }
          return undefined;
        },
      },
    },
  },
}));
// vite.config.js
