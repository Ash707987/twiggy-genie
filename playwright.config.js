import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 45000,
  use: { baseURL: "http://127.0.0.1:3100", headless: true },
  globalSetup: "./tests/browser/setup.js",
  reporter: [
    ["list"],
    ["html", { outputFolder: "outputs/browser-report", open: "never" }],
  ],
});
