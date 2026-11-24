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

export default defineConfig(({ command }) => ({
  // Allow NEXT_PUBLIC_* so Vercel can use the same Privy var name as Next.js projects.
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  define: {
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
    hmr: { overlay: false },
  },
  preview: {
    proxy: apiTopNewsProxy,
  },
  esbuild: {
    drop: command === "build" ? ["console", "debugger"] : [],
    legalComments: "none",
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@privy-io") || id.includes("styled-components")) {
            return "privy";
          }
          if (id.includes("@solana")) {
            return "solana";
          }
          if (id.includes("react-router") || id.includes("react-dom") || id.includes("/react/")) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
}));
