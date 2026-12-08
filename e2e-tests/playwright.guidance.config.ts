import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.js";

// The staff guidance journeys (plan 20261207-staff-guidance) read nothing from api but a case they create, so they need
// no mock state of their own; they run on a private port so they never sign personas into a developer's 3000/3200.
// 3223/3323 belong to the direction-notice suite, so this takes 3224/3324 and database 10. The local IDAM simulator on
// 5556 must already be running and seeded (see README). Redis defaults to 6379 and `GUIDANCE_REDIS_URL` points the app
// at another one.
export default defineConfig({
  ...base,
  fullyParallel: false,
  testIgnore: [],
  workers: 1,
  retries: 0,
  use: { ...base.use, baseURL: "http://localhost:3324" },
  projects: [{ name: "guidance", testMatch: /guidance\.spec\.ts/, use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "yarn mock:api --port 3224",
      url: "http://localhost:3224/health",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 60_000
    },
    {
      command: "yarn dev:app",
      url: "http://localhost:3324",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 120_000,
      env: {
        PORT: "3324",
        DEED_POLL_API_URL: "http://localhost:3224",
        REDIS_URL: process.env.GUIDANCE_REDIS_URL ?? "redis://127.0.0.1:6379/10",
        IDAM_REDIRECT_URI: "http://localhost:3324/oauth2/callback"
      }
    }
  ]
});
