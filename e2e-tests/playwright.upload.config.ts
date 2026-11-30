import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.js";

// The upload pre-check's journey answers the upload POST with a simulated gateway failure, so it gets a fresh mock and
// app of its own rather than the shared developer mock on 3200 (plan 20261119-upload-precheck-and-gateway-fallback).
// 3220/3320 and database 6 went to the application deletion journeys before this was built, so it takes the next ones.
// Redis on 6379 (database 7) and the local IDAM simulator on 5556 must already be running (see README).
export default defineConfig({
  ...base,
  fullyParallel: false,
  testIgnore: [],
  workers: 1,
  retries: 0,
  use: { ...base.use, baseURL: "http://localhost:3321" },
  projects: [{ name: "upload", testMatch: /upload-precheck\.spec\.ts/, use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "yarn mock:api --port 3221",
      url: "http://localhost:3221/health",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 60_000
    },
    {
      command: "yarn dev:app",
      url: "http://localhost:3321",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 120_000,
      env: {
        PORT: "3321",
        DEED_POLL_API_URL: "http://localhost:3221",
        REDIS_URL: "redis://127.0.0.1:6379/7",
        IDAM_REDIRECT_URI: "http://localhost:3321/oauth2/callback"
      }
    }
  ]
});
