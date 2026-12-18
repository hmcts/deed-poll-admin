/**
 * What an online applicant asked the court to consider, end to end in a browser (plan
 * `docs/plans/completed/20261218-citizen-court-consideration.md`, Task 3).
 *
 * One journey: a caseworker opens an online application whose applicant ticked two reasons, sees the request at the
 * top of the case page in staff wording and their own words, follows "refer the case" and finds the same request above
 * a reasons list with nothing ticked and no notes. That the panel is absent for an empty or null answer, the label
 * order and the escaping are pinned by the builder's and the templates' unit tests.
 *
 * **It seeds its own copy of KBDP2026-1010's answers** through `POST /__mock/cases`, rather than relying on
 * `yarn mock:seed` having been run: the default config's mock starts empty and outlives a run, and the seeded case's
 * reference is the seed's to keep. The answers and the reference shape are the seed's own (`scripts/seed-local-cases.mjs`).
 * The journey raises nothing, so it changes no other journey's counts.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { DEPLOYED_STACK_SKIP_REASON, RUNS_AGAINST_DEPLOYED_STACK, signInAsCaseworker } from "./idam-session.js";

// The config hands DEED_POLL_API_URL to the app it starts, not to this process, so the default is its mock's port.
const MOCK_API_URL = process.env.DEED_POLL_API_URL ?? "http://localhost:3200";
const HEADING = "The applicant has asked the court to consider something";
const FIRST_LINE = "Please do not publish my old name.";
const SECOND_LINE = "My former partner must not be able to find me.";
// govuk-frontend sets `aria-expanded` on the urgency radio that owns a reveal, which axe reports as aria-allowed-attr;
// waived by rule and element as `deed-polls.spec.ts` waives it on this same form (see `referral-form.njk`).
const UPSTREAM_RADIO_REVEAL = ["aria-allowed-attr: #urgency-2"];

test.skip(RUNS_AGAINST_DEPLOYED_STACK, DEPLOYED_STACK_SKIP_REASON);

test("a caseworker sees the applicant's request to the court on the case page and on the raise-a-referral page, with nothing pre-filled", async ({
  page,
  request
}) => {
  // Arrange: an online application whose applicant asked for two things, in their own words over two lines.
  const caseId = await onlineApplicationWithRequest(request);
  await signInAsCaseworker(page);

  // Act: the case page.
  await page.goto(`/deed-polls/${caseId}`);

  // Assert: the request sits at the top, in staff wording and the applicant's own words, line breaks kept.
  const casePanel = page.locator("[data-citizen-request]");
  await expect(casePanel.getByRole("heading", { level: 2, name: HEADING })).toBeVisible();
  await expect(casePanel.getByRole("listitem")).toHaveText(["Non-publication request", "Domestic abuse considerations"]);
  await expect(casePanel).toContainText("In their words:");
  await expect(casePanel.locator("[data-citizen-request-details] p")).toHaveText([FIRST_LINE, SECOND_LINE]);
  await expect(casePanel).toContainText("Any evidence they uploaded is on the Documents tab as 'Evidence for a request to the court'.");
  await expectNoAccessibilityViolations(page);

  // Act: follow the panel's own link to raise a referral.
  await casePanel.getByRole("link", { name: "refer the case" }).click();

  // Assert: the same request above the reasons, and the form exactly as it is for any case — nothing ticked, no notes.
  await expect(page).toHaveURL(new RegExp(`/deed-polls/${caseId}/referrals/new$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Refer this case to a Master");
  const formPanel = page.locator("[data-citizen-request]");
  await expect(formPanel.getByRole("heading", { level: 2, name: HEADING })).toBeVisible();
  await expect(formPanel.getByRole("listitem")).toHaveText(["Non-publication request", "Domestic abuse considerations"]);
  await expect(formPanel.getByRole("link", { name: "refer the case" })).toHaveCount(0);
  const reasons = page.getByRole("group", { name: "Why are you referring this case?" });
  await expect(reasons).toBeVisible();
  const panelBox = await formPanel.boundingBox();
  const reasonsBox = await reasons.boundingBox();
  expect(panelBox && reasonsBox && panelBox.y < reasonsBox.y).toBe(true);
  const boxes = page.locator('main input[type="checkbox"][name="reasons"]');
  expect(await boxes.count()).toBeGreaterThan(0);
  for (const box of await boxes.all()) await expect(box).not.toBeChecked();
  await expect(page.locator("main #notes")).toHaveValue("");
  await expectNoAccessibilityViolations(page, UPSTREAM_RADIO_REVEAL);

  // Welsh: the panel renders in the cy locale (its copy mirrors English until translated).
  const languageToggle = page.locator(".language");
  await languageToggle.click();
  await expect(page).toHaveURL(/\?lng=cy/);
  await expect(languageToggle).toContainText("English");
  await expect(page.locator("[data-citizen-request]").getByRole("heading", { level: 2, name: HEADING })).toBeVisible();
  await languageToggle.click();
  await expect(page).toHaveURL(/\?lng=en/);
});

async function onlineApplicationWithRequest(request: APIRequestContext): Promise<string> {
  const created = await request.post(`${MOCK_API_URL}/__mock/cases`, {
    data: {
      type: "Adult",
      state: "Received",
      newForename: "Cora",
      newSurname: "Courtrequest",
      displayReference: `KBDP2026-${String(Math.floor(Math.random() * 100_000)).padStart(5, "0")}`,
      dateReceived: "2026-12-01T00:00:00.000",
      citizenConsiderations: ["NonPublication", "DomesticAbuse"],
      citizenConsiderationDetails: `${FIRST_LINE}\n${SECOND_LINE}`
    }
  });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id;
}

/** The WCAG scope every other journey checks, reported as `id: selector` so a failure names the element. */
async function expectNoAccessibilityViolations(page: Page, waived: readonly string[] = []): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const found = results.violations.flatMap((violation) => violation.nodes.map((node) => `${violation.id}: ${node.target}`));

  expect(found.filter((violation) => !waived.includes(violation))).toEqual([]);
}
