/**
 * The staff guidance, end to end (plan `docs/plans/20261207-staff-guidance.md`, Task 7).
 *
 * What only a browser shows: the contextual link on the place where the task is done reaches the right guide for that
 * persona, a guide the persona may not read is a 404 like any unknown address, and a judge's list holds only the Master
 * guides. Which guide each persona may read is `registry.test.ts`'s matrix; which places link to which guide is
 * `guidance-link.njk.test.ts`'s.
 *
 * Run with `yarn test:guidance`, with the IDAM simulator up and seeded (see the config). It signs itself in, as the
 * other private-port suites do.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { DEPLOYED_STACK_SKIP_REASON, RUNS_AGAINST_DEPLOYED_STACK, signInAsCaseworker, signInAsJudge, signInAsTeamLeader } from "./idam-session.js";

const MOCK = "http://localhost:3224";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const UNDER_REVIEW = "Tell your Team leader if something does not match what you do.";

test.skip(RUNS_AGAINST_DEPLOYED_STACK, DEPLOYED_STACK_SKIP_REASON);

test("a caseworker follows the help on a case's referrals to the guide, and cannot open a Team leader guide", async ({ page, request }) => {
  // Arrange
  const created = await request.post(`${MOCK}/__mock/cases`, {
    data: { type: "Adult", state: "Received", newForename: "Guidance", newSurname: `Journey${Date.now()}`, displayReference: "KBDP2026-09124" }
  });
  expect(created.status(), await created.text()).toBe(201);
  await signInAsCaseworker(page);

  const casePage = `/deed-polls/${(await created.json()).id}`;

  // Act
  await page.goto(casePage);
  await page.getByRole("tab", { name: "Referrals" }).click();
  await page.getByRole("link", { name: "Help with referrals: Raising a referral" }).click();

  // Assert
  await expect(page).toHaveURL(/\/guidance\/raising-a-referral\?from=/);
  await expectGuide(page, "Raising a referral");

  // The guide's back link returns to the tab the caseworker was working on.
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(`${casePage}#referrals`);
  await expect(page.getByRole("tab", { name: "Referrals" })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("link", { name: "Guidance", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Working on applications", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team leader and Delivery Manager tasks" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sending notices to the Gazette" })).toHaveCount(0);
  await accessible(page);

  const refused = await page.goto("/guidance/sending-notices-to-the-gazette");
  expect(refused?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
});

test("a Team leader reaches the Gazette guide from the Gazette page", async ({ page }) => {
  // Arrange
  await signInAsTeamLeader(page);

  // Act
  await page.goto("/deed-polls/gazette");
  await page.getByRole("link", { name: "Help with the Gazette", exact: true }).click();

  // Assert
  await expect(page).toHaveURL("/guidance/sending-notices-to-the-gazette?from=%2Fdeed-polls%2Fgazette");
  await expectGuide(page, "Sending notices to the Gazette");
});

test("a judge sees only the Master guides", async ({ page }) => {
  // Arrange
  await signInAsJudge(page);

  // Act
  await page.getByRole("link", { name: "Help with your referrals", exact: true }).click();

  // Assert
  await expect(page).toHaveURL("/guidance/your-referrals?from=%2Fjudicial%2Freferrals%2Fmine");
  await expectGuide(page, "Your referrals");
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL("/judicial/referrals/mine");

  await page.getByRole("link", { name: "Guidance", exact: true }).click();
  const main = page.locator("main");
  await expect(main.getByRole("heading", { name: "Master tasks", level: 2 })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Working on applications" })).toHaveCount(0);
  await expect(main.getByRole("heading", { name: "Team leader and Delivery Manager tasks" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Raising a referral" })).toHaveCount(0);
  await accessible(page);

  expect((await page.goto("/guidance/raising-a-referral"))?.status()).toBe(404);
});

async function expectGuide(page: Page, title: string): Promise<void> {
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(page.locator("main")).toContainText(UNDER_REVIEW);
  await accessible(page);
}

async function accessible(page: Page): Promise<void> {
  expect((await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations).toEqual([]);
}
