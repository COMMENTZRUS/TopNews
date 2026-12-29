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
  plugins: [
    react(),
    nodePolyfills({
      include: ["buffer", "process", "stream", "crypto", "events", "util", "vm"],
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
      protocolImports: true,
    }),
  ],
  base: "/",
  server: {
    proxy: apiTopNewsProxy,
    hmr: { overlay: false },
  },
  preview: {
    proxy: apiTopNewsProxy,
  },
  esbuild: {
    drop: command === "build" ? ["debugger"] : [],
    pure: command === "build" ? ["console.log", "console.debug", "console.info"] : [],
    legalComments: "none",
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(
              id,
            )
          ) {
            return "react-vendor";
          }
          if (
            /[\\/]vite-plugin-node-polyfills[\\/]shims[\\/](buffer|process|global)/.test(id) ||
            /[\\/]node_modules[\\/](buffer|process|ieee754|base64-js)[\\/]/.test(id)
          ) {
            return "polyfills-core";
          }
          return undefined;
        },
      },
    },
  },
}));
