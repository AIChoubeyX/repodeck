import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  preserveOutput: "never",
  use: { baseURL: "http://localhost:3000", channel: "chrome", trace: "off" },
  reporter: "list",
});
