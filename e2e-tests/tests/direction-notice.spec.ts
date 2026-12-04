/**
 * The Master's direction carried to the Enrolment tab and the Gazette batch review, end to end (plan
 * `docs/plans/20261201-referral-direction-warning.md`).
 *
 * Each journey's case is enrolled, still set to publish in full, and holds a referral a Master directed with changes
 * to the standard publication. The direction is api's own: the referral is raised into the queue, sent to a Master of
 * this run's own and directed through the mock's contract routes, never written onto the record, because the notice
 * reads the state api's machine reaches. The rule's matrix (states, sources, null versus false) is
 * `direction-notice.test.ts`'s; what only a browser shows is the warning drawn on both real pages, with axe over it.
 *
 * Run with `yarn test:direction-notice`, with the IDAM simulator up and seeded (see the config). It signs itself in,
 * as the other private-port suites do.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { CASEWORKER_EMAIL, DEPLOYED_STACK_SKIP_REASON, RUNS_AGAINST_DEPLOYED_STACK, signInAsCaseworker, signInAsTeamLeader } from "./idam-session.js";
import { bearer, newMaster, sendToMaster } from "./masters.js";

const MOCK = "http://localhost:3223";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const DIRECTIONS = "Publish the last name only.";
const CHANGES_WARNING = "The Master directed changes to the standard publication in the London Gazette.";
const STILL_SET_TO_PUBLISH =
  "This application is still set to be published in full in the London Gazette. Check the Master's direction before enrolling or sending it.";

test.skip(RUNS_AGAINST_DEPLOYED_STACK, DEPLOYED_STACK_SKIP_REASON);

test("a caseworker sees the Master's publication warning on the Enrolment tab", async ({ page, request }) => {
  // Arrange
  const { caseId, master } = await directedCase(request, "Enrolment");
  await signInAsCaseworker(page);

  // Act
  await page.goto(`/deed-polls/${caseId}/edit/enrolment`);

  // Assert: the warning, the direction in the referral page's words, and the way to the referral
  await expectDirection(page, master);
  await page.getByRole("link", { name: "View the referral" }).click();
  await expect(page).toHaveURL(new RegExp(`/deed-polls/${caseId}/referrals/[^/]+$`));
  await expect(page.locator("main")).toContainText(DIRECTIONS);
});

test("a Team leader sees the Master's publication warning when reviewing the case for a Gazette batch", async ({ page, request }) => {
  // Arrange
  const { reference, master } = await directedCase(request, "Gazette");
  await signInAsTeamLeader(page);
  await page.goto("/deed-polls/gazette/batch");

  // Act
  await page.getByRole("button", { name: `Review application ${reference}`, exact: true }).click();

  // Assert: the same notice above the checklist, which still completes as before
  await expectDirection(page, master);
  for (const box of await page.locator('input[name="checks"]').all()) await box.check();
  await page.getByRole("button", { name: "Complete review", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: `Select ${reference}`, exact: true })).toBeEnabled();
});

async function expectDirection(page: Page, master: string): Promise<void> {
  const notice = page.locator('[data-direction-notice="shown"]');
  const warning = notice.locator(".govuk-warning-text");
  await expect(warning).toContainText(CHANGES_WARNING);
  await expect(warning).toContainText(DIRECTIONS);
  await expect(warning).toContainText(STILL_SET_TO_PUBLISH);
  await expect(notice.getByRole("heading", { name: "Direction from the Master", level: 2 })).toBeVisible();
  await expect(notice.locator(".govuk-summary-list__row", { hasText: "Decision" }).first()).toContainText("Approved");
  await expect(notice.locator(".govuk-summary-list__row", { hasText: "Decided by" })).toContainText(master);
  await accessible(page);
}

/**
 * An enrolled case still set to publish in full, ready for the Gazette, whose referral a Master has directed with
 * changes to the standard publication. Every step is checked, because a refusal part-way leaves no direction and the
 * journey would then fail on a notice that is correctly absent.
 */
async function directedCase(request: APIRequestContext, label: string): Promise<{ caseId: string; reference: string; master: string }> {
  const reference = `DIRECTION-${label}-${Date.now().toString(36)}`;
  const created = await request.post(`${MOCK}/__mock/cases`, {
    data: {
      type: "Adult",
      state: "Enroled",
      publishToLondonGazette: true,
      dateNoticeSentToLondonGazette: null,
      dateEnroled: "2020-01-01T00:00:00",
      displayReference: reference,
      oldForename: "Former",
      oldSurname: "Applicant",
      newForename: "New",
      newSurname: "Applicant"
    }
  });
  expect(created.status(), await created.text()).toBe(201);
  const caseId: string = (await created.json()).id;

  const master = await newMaster(request, label, MOCK);
  const raised = await request.post(`${MOCK}/caseworker/cases/${caseId}/referrals`, {
    headers: bearer({ sub: CASEWORKER_EMAIL }),
    data: { reasons: ["Minor", "MinorCourtOrder"], urgency: "Normal" }
  });
  expect(raised.status(), await raised.text()).toBe(201);
  const referralId: string = (await raised.json()).id;
  await sendToMaster(request, referralId, master.id, MOCK);

  const directed = await request.post(`${MOCK}/judicial/referrals/${referralId}/direction`, {
    headers: bearer({ sub: master.judge }),
    data: { decision: "Approved", changesToStandardPublication: true, directionsText: DIRECTIONS }
  });
  expect(directed.status(), await directed.text()).toBe(200);

  return { caseId, reference, master: (await directed.json()).decidedBy ?? master.judge };
}

// govuk-frontend sets aria-expanded on a radio that reveals a conditional panel, which axe reports as
// aria-allowed-attr; the Enrolment tab's Customise radio does so. Waived by rule and element, as judicial.spec.ts does.
const UPSTREAM_RADIO_REVEAL = ["aria-allowed-attr: #gazettePublication-3"];

async function accessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const found = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
  expect(found.filter((finding) => !UPSTREAM_RADIO_REVEAL.includes(finding))).toEqual([]);
}
