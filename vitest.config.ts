import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    environmentOptions: {
      jsdom: {
        url: "https://topnews.network",
      },
    },
    include: ["src/**/__tests__/**/*.test.ts", "src/**/*.test.ts"],
  },
});
