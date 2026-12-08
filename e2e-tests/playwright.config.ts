import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  // Each needs its own app: a fresh mock for Gazette and for the settings journey, whose save must never land on a
  // shared developer mock (both yarn test:gazette), a 330-second idle limit for the session
  // timeout (yarn test:session), a mock whose preview scenario can be switched for the document viewer
  // (yarn test:document-viewer), a mock whose referral clock and window cap the queue's journeys may move
  // (yarn test:referrals), and a mock whose deletion outcomes the deletion journeys switch (yarn
  // test:application-deletion and yarn test:document-deletion), the upload pre-check (yarn test:upload), and the
  // direction notice journeys, which send referrals to Masters and so move the referral clock (yarn
  // test:direction-notice), and the staff guidance journeys, which sign their personas in on a private port (yarn test:guidance).
  testIgnore:
    /(gazette|service-settings|session-timeout|document-viewer|referral-queue|application-deletion|document-deletion|upload-precheck|direction-notice|guidance)\.spec\.ts/,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 4 : undefined,
  // `CI`-gated, and Jenkins does not set `CI` — which is why `test:smoke` overrides the reporters on the
  // command line rather than relying on this. `YarnBuilder.smokeTest()` collects
  // `smoke-output/**/*result.xml` relative to the repo root with `allowEmptyResults: true`, so a smoke run
  // reporting to the console only would be swallowed: the one check a deployed environment gets would
  // publish nothing and still look green.
  reporter: process.env.CI
    ? [["dot"], ["github"], ["junit", { outputFile: "junit-results.xml" }], ["html", { outputFolder: "playwright-report", open: "never" }]]
    : "list",
  use: {
    // `TEST_URL` is the only override, and it is load-bearing: `sectionDeployToAKS` sets it to the
    // environment it has just deployed and then runs `yarn test:smoke`. The template's
    // `EXPRESSJS_MONOREPO_TEMPLATE_WEB_URL` used to be read *first* here and is set by nothing in this repo
    // or the pipeline — set on an agent it would have outranked `TEST_URL`, pointing the post-deploy gate at
    // the wrong host while still reporting green.
    baseURL: process.env.TEST_URL || "http://localhost:3000",
    trace: "on-first-retry",
    headless: true,
    screenshot: "only-on-failure",
    video: process.env.CI ? "retain-on-failure" : "off"
  },
  projects: [
    // Signs in through real local IDAM once per role fixture and saves each distinct session,
    // so the journeys do not each pay for the OIDC round trip.
    // `requireAuth` is global, so every page but the public allowlist needs one.
    // See ./tests/idam-session.ts.
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/
    },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"]
    }
  ],
  // Two servers, and the mock is its own entry rather than being backgrounded inside the app's command.
  // `yarn dev:nowatch` starts it with `&` and nothing gates on it, so a first case-page request that beat
  // the mock's bind rendered the 500 page — a flake that reads as an application bug. The mock serves
  // /health for exactly this.
  webServer: process.env.TEST_URL
    ? undefined
    : [
        {
          command: "yarn mock:api",
          url: "http://localhost:3200/health",
          reuseExistingServer: !process.env.CI,
          timeout: 60 * 1000,
          cwd: "..",
          stdout: "pipe",
          stderr: "pipe"
        },
        {
          command: "yarn dev:nowatch:web",
          url: "http://localhost:3000",
          reuseExistingServer: !process.env.CI,
          timeout: 120 * 1000,
          cwd: "..",
          stdout: "pipe",
          stderr: "pipe"
        }
      ]
});
