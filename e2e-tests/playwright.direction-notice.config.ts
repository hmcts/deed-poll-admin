import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.js";

// The direction notice's journeys send referrals to Masters, which moves the mock's referral clock into a window and
// may raise the window's cap, so they get a fresh mock of their own (plan 20261201-referral-direction-warning).
// 3221/3321 and 3222/3322 belong to the upload and document-deletion suites, so this takes 3223/3323 and database 9.
// The local IDAM simulator on 5556 must already be running and seeded (see README). Redis defaults to 6379 and
// `DIRECTION_NOTICE_REDIS_URL` points the app at another one.
export default defineConfig({
  ...base,
  fullyParallel: false,
  testIgnore: [],
  workers: 1,
  retries: 0,
  use: { ...base.use, baseURL: "http://localhost:3323" },
  projects: [{ name: "direction-notice", testMatch: /direction-notice\.spec\.ts/, use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "yarn mock:api --port 3223",
      url: "http://localhost:3223/health",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 60_000
    },
    {
      command: "yarn dev:app",
      url: "http://localhost:3323",
      reuseExistingServer: false,
      cwd: "..",
      timeout: 120_000,
      env: {
        PORT: "3323",
        DEED_POLL_API_URL: "http://localhost:3223",
        REDIS_URL: process.env.DIRECTION_NOTICE_REDIS_URL ?? "redis://127.0.0.1:6379/9",
        IDAM_REDIRECT_URI: "http://localhost:3323/oauth2/callback"
      }
    }
  ]
});
