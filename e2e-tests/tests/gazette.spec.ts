import { AxeBuilder } from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { CASEWORKER_EMAIL, signInAsAdmin, signInAsCaseworker, signInAsDeliveryManager, signInAsJudge, signInAsTeamLeader } from "./idam-session.js";
import { bearer, newMaster, sendToMaster } from "./masters.js";

const MOCK = "http://localhost:3216";
const READY = "/deed-polls/gazette";
const HISTORY = `${READY}/history`;
const SETTINGS = "/deed-polls/settings";
// `page.request` sends no fetch metadata, and the same-origin gate refuses a signed-in write without it, as a browser's own form post never is.
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };

test("Delivery Manager follows the empty and populated Gazette worklist, application details and paginated history", async ({ page, request }) => {
  test.slow();
  await signInAsDeliveryManager(page);
  await expect(page.getByText("Applications ready for the Gazette: 0", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "View Gazette applications" }).click();
  await expect(page.getByText("There are no applications ready for the Gazette.")).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "Send history", exact: true }).click();
  await expect(page.getByText("No notices have been sent to the Gazette.")).toBeVisible();
  await accessible(page);

  const firstId = await seedGazette(request);
  await page.goto("/deed-polls");
  await expect(page.getByText("Applications ready for the Gazette: 26", { exact: true })).toBeVisible();
  const readyLink = page.getByRole("link", { name: "View Gazette applications" });
  await readyLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(READY);
  await expect(page.locator("tbody tr")).toHaveCount(25);
  await expect(page.locator("tbody tr").first()).toContainText("KBDP2026-00001");
  await expect(page.locator("tbody tr").first().getByText("Private", { exact: true })).toBeVisible();
  await expect(page.getByText("1 to 25 of 26 applications", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await accessible(page);
  await page.getByRole("link", { name: "KBDP2026-00001", exact: true }).click();
  await expect(page).toHaveURL(`/deed-polls/${firstId}`);
  await expect(page.locator("main")).toContainText("GazetteJourney");
  await page.goBack();
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByText("26 to 26 of 26 applications", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("KBDP2026-00026");

  await page.getByRole("link", { name: "Send history", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(25);
  const newest = page.locator("tbody tr").first();
  await expect(newest.getByRole("cell").nth(0)).toContainText("26 September 2026");
  await expect(newest.getByRole("cell").nth(1)).toHaveText("Gazette <administrator>");
  await expect(newest.getByRole("cell").nth(2)).toHaveText("101");
  await expect(newest.getByRole("listitem")).toHaveCount(100);
  await expect(newest.getByRole("listitem").first()).toHaveText("<reference-001>");
  await expect(newest.getByText("Only some application references are shown.")).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByText("26 to 26 of 26 sends", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText("Only some application references are shown.")).toHaveCount(0);
  await page.getByRole("link", { name: "Applications ready for the Gazette", exact: true }).click();
  await expect(page).toHaveURL(READY);

  // This test owns its login/session; changing locale cannot affect another spec's saved session.
  await page.goto(`${READY}?lng=cy`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ceisiadau sy’n barod ar gyfer y Gazette");
  await expect(page.getByText("1 i 25 o 26 o geisiadau", { exact: true })).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "Hanes anfon", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hanes anfon i’r Gazette");
  await expect(page.getByText("Dim ond rhai cyfeirnodau ceisiadau sy’n cael eu dangos.")).toBeVisible();
  await accessible(page);
});

for (const [role, signIn] of [
  ["legacy admin", signInAsAdmin],
  ["ordinary caseworker", signInAsCaseworker],
  ["judge", signInAsJudge]
] as const) {
  test(`${role} sees no Gazette count or settings links and is refused all Gazette and settings pages`, async ({ page }) => {
    await signIn(page);
    // A judge holds no staff access, so the case list is itself refused; the links below are only drawn on it.
    if (role !== "judge") {
      await page.goto("/deed-polls?filter=readyForPublication");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deed poll cases");
      await expect(page.getByText("All applications", { exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "View Gazette applications" })).toHaveCount(0);
      await expect(page.getByText(/Applications ready for the Gazette:/)).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Service settings" })).toHaveCount(0);
    }
    for (const path of [
      SETTINGS,
      `${SETTINGS}/gazette-recipient`,
      READY,
      HISTORY,
      `${READY}/settings`,
      `${READY}/batch`,
      `${READY}/requests`,
      `${READY}/requests/00000000-0000-4000-8000-000000000001`
    ]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(403);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
      await expect(page.locator("main")).not.toContainText("GazetteJourney");
      await accessible(page);
    }
  });
}

test("Delivery Manager sets and changes the Gazette recipient, with validation and stale-edit protection", async ({ page, context }) => {
  await signInAsDeliveryManager(page);
  await page.goto(READY);
  await page.getByRole("link", { name: "Gazette recipient", exact: true }).click();
  await expect(page).toHaveURL(`${SETTINGS}#gazette-recipient`);
  await expect(page.getByText("The recipient email address has not been set.")).toBeVisible();
  await page.getByRole("button", { name: "Save recipient", exact: true }).click();
  await expect(page.getByRole("link", { name: "Enter the Gazette recipient email address", exact: true })).toBeVisible();
  await accessible(page);
  await page.getByLabel("Recipient email address", { exact: true }).fill("gazette@example.com");
  await page.getByRole("button", { name: "Save recipient", exact: true }).click();
  await expect(page.getByText("Recipient email address saved.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Recipient email address", { exact: true })).toHaveValue("gazette@example.com");
  await accessible(page);
  const stale = await context.newPage();
  // The old address, kept as a redirect for anything that still links to it.
  await stale.goto(`${READY}/settings`);
  await expect(stale).toHaveURL(`${SETTINGS}#gazette-recipient`);
  await page.getByLabel("Recipient email address", { exact: true }).fill("new-gazette@example.com");
  await page.getByRole("button", { name: "Save recipient", exact: true }).click();
  await stale.getByLabel("Recipient email address", { exact: true }).fill("stale@example.com");
  await stale.getByRole("button", { name: "Save recipient", exact: true }).click();
  await expect(stale.getByRole("link", { name: "Reload recipient settings", exact: true })).toBeVisible();
  await expect(stale.getByRole("button", { name: "Save recipient", exact: true })).toHaveCount(0);
  await accessible(stale);
  await stale.close();
  await page.goto(`${SETTINGS}?lng=cy`);
  await page.getByRole("tab", { name: "Derbynnydd y Gazette", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Derbynnydd y Gazette" })).toBeVisible();
  await expect(page.getByLabel("Cyfeiriad e-bost y derbynnydd", { exact: true })).toHaveValue("new-gazette@example.com");
  await accessible(page);
});

async function seedGazette(request: APIRequestContext): Promise<string> {
  let firstId = "";
  for (let n = 1; n <= 26; n++) {
    const date = String(n).padStart(2, "0");
    const response = await request.post(`${MOCK}/__mock/cases`, {
      data: {
        type: "Adult",
        state: "Enroled",
        newForename: "Ada",
        newSurname: "GazetteJourney",
        displayReference: `KBDP2026-${String(n).padStart(5, "0")}`,
        dateReceived: "2026-01-01T00:00:00.000",
        dateEnroled: `2026-02-${date}T00:00:00.000`,
        privacy: n === 1 ? "Private" : "Normal",
        publishToLondonGazette: true
      }
    });
    expect(response.status(), await response.text()).toBe(201);
    if (n === 1) firstId = (await response.json()).id;
    const batch = await request.post(`${MOCK}/__mock/gazette-batches`, {
      data: {
        sentAt: `2026-09-${date}T12:00:00.000`,
        sentBy: "Gazette <administrator>",
        referenceNumbers: Array.from({ length: n === 26 ? 101 : 1 }, (_, i) => `<reference-${String(101 - i).padStart(3, "0")}>`)
      }
    });
    expect(batch.status(), await batch.text()).toBe(201);
  }
  return firstId;
}

// govuk-frontend sets `aria-expanded` on the radio that owns a conditional reveal, which axe reports as aria-allowed-attr.
// Only the Customise radio (the third) is waived, and only for that rule.
const UPSTREAM_RADIO_REVEAL = ["aria-allowed-attr: #gazettePublication-3"];

async function accessible(page: Page, waived: string[] = []): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const found = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
  expect(found.filter((finding) => !waived.includes(finding))).toEqual([]);
}

test("Delivery Manager checks every request outcome and the full membership of an older send", async ({ page, request }) => {
  test.slow();
  const explanations = {
    Preparing: "The request is being prepared.",
    Sending: "The email is being sent.",
    Sent: "The email has been accepted for sending.",
    NotSent: "The email was not sent.",
    Uncertain: "The email may have been sent."
  };
  for (const [index, state] of Object.keys(explanations).entries()) {
    const batchId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    const seeded = await request.post(`${MOCK}/__mock/gazette-requests`, {
      data: {
        status: {
          batchId,
          state,
          submittedAt: "2026-10-01T12:00:00",
          submittedBy: "Request administrator",
          caseCount: 1,
          recipientEmail: "gazette@example.com",
          recipientRevision: 1,
          adultCount: 1,
          minorCount: 0
        },
        cases: [{ caseId: `request-case-${index}`, referenceNumber: `<frozen-${index}>` }]
      }
    });
    expect(seeded.status(), await seeded.text()).toBe(201);
  }
  await signInAsDeliveryManager(page);
  await page.goto(READY);
  await page.getByRole("link", { name: "Gazette requests", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await accessible(page);
  for (const [index, [state, explanation]] of Object.entries(explanations).entries()) {
    const batchId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    await page.goto(`${READY}/requests/${batchId}`);
    await expect(page.getByText(explanation, { exact: false })).toBeVisible();
    await expect(page.getByRole("cell", { name: `<frozen-${index}>`, exact: true })).toBeVisible();
    await expect(page.locator("main form")).toHaveCount(0);
    await page.getByRole("link", { name: "Refresh status", exact: true }).click();
    await expect(page.getByText(explanation, { exact: false })).toBeVisible();
    await accessible(page);
    if (state === "Uncertain") {
      await page.goto(`${READY}/requests/${batchId}?lng=cy`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cais Gazette");
      await expect(page.getByText("Canlyniad ansicr", { exact: true })).toBeVisible();
      await accessible(page);
    }
  }
  const legacy = "00000000-0000-4000-8000-000000000099";
  const seed = await request.post(`${MOCK}/__mock/gazette-batches`, {
    data: {
      id: legacy,
      sentAt: "2026-10-08T12:00:00",
      sentBy: "Legacy sender",
      referenceNumbers: Array.from({ length: 101 }, (_, n) => `LEGACY-${String(n + 1).padStart(3, "0")}`)
    }
  });
  expect(seed.status()).toBe(201);
  await page.goto(`${HISTORY}?lng=en`);
  await page.locator("tbody tr").first().getByRole("link", { name: "View request and all application references" }).click();
  await expect(page).toHaveURL(`${READY}/requests/${legacy}`);
  await expect(page.getByText("Some details were not recorded for older sends.")).toBeVisible();
  for (let n = 0; n < 4; n++) await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByText("101 to 101 of 101 applications", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "LEGACY-101", exact: true })).toBeVisible();
  await accessible(page);
});

test("Delivery Manager completes mandatory reviews and confirms Gazette requests, recovering a lost response without a second send", async ({
  page,
  request
}) => {
  test.slow();
  await signInAsDeliveryManager(page);
  await page.goto(`${SETTINGS}#gazette-recipient`);
  await page.getByLabel("Recipient email address", { exact: true }).fill("reviewed-gazette@example.com");
  await page.getByRole("button", { name: "Save recipient", exact: true }).click();
  const explanations = {
    Sent: "The email has been accepted for sending.",
    Preparing: "The request is being prepared.",
    Sending: "The email is being sent.",
    NotSent: "The email was not sent.",
    Uncertain: "The email may have been sent."
  };
  for (const [index, [state, explanation]] of Object.entries(explanations).entries()) {
    const references = [`SEND-${state}-ADULT`, ...(state === "Sent" ? ["SEND-Sent-MINOR"] : [])];
    for (const [group, reference] of references.entries()) {
      const seeded = await request.post(`${MOCK}/__mock/cases`, {
        data: {
          type: group === 0 ? "Adult" : "Minor",
          state: "Enroled",
          publishToLondonGazette: true,
          dateNoticeSentToLondonGazette: null,
          dateEnroled: "2020-01-01T00:00:00",
          displayReference: reference,
          oldForename: "Former",
          oldMiddleName: "OldMiddle",
          oldSurname: "Applicant",
          newForename: "New",
          newMiddleName: "NewMiddle",
          newSurname: "Applicant"
        }
      });
      expect(seeded.status()).toBe(201);
    }
    await page.goto(`${READY}/batch`);
    for (const reference of references) {
      await expect(page.getByRole("checkbox", { name: `Select ${reference}`, exact: true })).toBeDisabled();
      await page.getByRole("button", { name: `Review application ${reference}`, exact: true }).click();
      await expect(page.getByText("Former OldMiddle Applicant", { exact: true })).toBeVisible();
      if (index === 0) {
        await page.getByRole("button", { name: "Complete review", exact: true }).click();
        await expect(page.getByRole("link", { name: "Complete all five checks before selecting this application", exact: true })).toBeVisible();
        await accessible(page);
      }
      for (const box of await page.locator('input[name="checks"]').all()) await box.check();
      await page.getByRole("button", { name: "Complete review", exact: true }).click();
      await page.getByRole("checkbox", { name: `Select ${reference}`, exact: true }).check();
    }
    await page.getByRole("button", { name: "Check selected applications", exact: true }).click();
    await expect(page.getByText("reviewed-gazette@example.com", { exact: true })).toBeVisible();
    for (const reference of references) await expect(page.getByRole("listitem").filter({ hasText: reference })).toBeVisible();
    await accessible(page);
    const confirmationForm = await page.locator('input[name="journey"]').inputValue();
    if (index === 0) {
      await page.getByRole("button", { name: "Confirm and send email", exact: true }).click();
      await expect(page.getByRole("link", { name: "Confirm the recipient and applications before sending", exact: true })).toBeVisible();
    }
    expect((await request.post(`${MOCK}/__mock/gazette-outcome`, { data: { state, loseResponse: state === "Sent" || state === "Uncertain" } })).status()).toBe(
      200
    );
    await page.getByRole("checkbox", { name: "I confirm that these reviewed applications should be sent to this recipient.", exact: true }).check();
    // A duplicated confirmation tab can post the same request while the original submits.
    const duplicate =
      state === "Sending"
        ? page.request.post(`${READY}/batch`, { headers: SAME_ORIGIN, form: { journey: confirmationForm, action: "send", confirmed: "yes" } })
        : null;
    await page.getByRole("button", { name: "Confirm and send email", exact: true }).click();
    if (state === "Sent" || state === "Uncertain") {
      await expect(page.getByRole("button", { name: "Check request status", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Confirm and send email", exact: true })).toHaveCount(0);
      await accessible(page);
      await page.getByRole("button", { name: "Check request status", exact: true }).click();
    }
    await expect(page).toHaveURL(/\/deed-polls\/gazette\/requests\/[a-f0-9-]+$/);
    const statusUrl = page.url();
    if (duplicate) expect((await duplicate).url()).toBe(statusUrl);
    await expect(page.getByText(explanation, { exact: false })).toBeVisible();
    await expect(page.locator("main form")).toHaveCount(0);
    await accessible(page);
    if (state === "Sent") {
      // Reposting the old confirmation after acceptance cannot send another email, even if the browser missed the redirect.
      const repeat = await page.request.post(`${READY}/batch`, { headers: SAME_ORIGIN, form: { journey: confirmationForm, action: "send", confirmed: "yes" } });
      expect(repeat.status()).toBe(400);
      expect(await repeat.text()).toContain("has changed since it was reviewed");
      await page.goto(HISTORY);
      await expect(page.locator("tbody tr").filter({ hasText: "SEND-Sent-ADULT" })).toHaveCount(1);
    }
    if (state === "Uncertain") {
      await page.goto(`${statusUrl}?lng=cy`);
      await expect(page.getByText("Canlyniad ansicr", { exact: true })).toBeVisible();
      await accessible(page);
      await page.goto(`${READY}/batch?lng=cy`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Adolygu ceisiadau ar gyfer y Gazette");
      await page.getByRole("button", { name: `Adolygu’r cais ${references[0]}`, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cwblhau rhestr wirio’r cais");
      await accessible(page);
    }
  }
});

test("a caseworker customises a case's Gazette publication, and a Team leader sees the tag and what the sheet will leave blank", async ({ page, request }) => {
  test.slow();
  const suffix = Date.now().toString(36);
  const customised = `CHOICE-CUSTOM-${suffix}`;
  const transgenderMinor = `CHOICE-TGMINOR-${suffix}`;
  const ids: Record<string, string> = {};
  for (const [reference, type] of [
    [customised, "Adult"],
    [transgenderMinor, "MinorTransgender"]
  ]) {
    const created = await request.post(`${MOCK}/__mock/cases`, {
      data: {
        type,
        state: "Enroled",
        publishToLondonGazette: true,
        dateNoticeSentToLondonGazette: null,
        // Oldest first, so both rows sit on the first page whatever else the run has seeded.
        dateEnroled: "2018-01-01T00:00:00",
        displayReference: reference,
        newForename: "Choice",
        newSurname: "Journey"
      }
    });
    expect(created.status(), await created.text()).toBe(201);
    ids[reference] = (await created.json()).id;
  }

  await signInAsCaseworker(page);
  // The Referral to Master tab is retired, so the old "Publish to Gazette" tick-box has no form to sit on.
  await page.goto(`/deed-polls/${ids[customised]}/edit/referral`);
  await expect(page.getByRole("checkbox", { name: "Publish to Gazette", exact: true })).toHaveCount(0);
  // api refuses to save a case carrying an enrolment date with fewer than two witnesses, which is arrangement here.
  for (const name of ["Ada Lovelace", "Grace Hopper"]) {
    await page.goto(`/deed-polls/${ids[customised]}/witnesses/new`);
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Address").fill("1 High Street, London");
    await page.getByLabel("Occupation").fill("Mathematician");
    await page.getByLabel("No").check();
    await page.getByRole("button", { name: "Add witness" }).click();
    await expect(page).toHaveURL(`/deed-polls/${ids[customised]}#witnesses`);
  }
  await page.goto(`/deed-polls/${ids[customised]}/edit/enrolment`);
  await expect(page.getByRole("checkbox", { name: "Publish to Gazette", exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Publish in The Gazette", exact: true })).toBeChecked();

  // Customise with nothing ticked is refused on the field, in api's own words, and nothing is written.
  await page.getByRole("radio", { name: "Customise publication in The Gazette", exact: true }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Tick at least one detail to publish, or choose Do not publish.").first()).toBeVisible();
  await expect(page.getByRole("radio", { name: "Customise publication in The Gazette", exact: true })).toBeChecked();
  await accessible(page, UPSTREAM_RADIO_REVEAL);

  await page.getByRole("checkbox", { name: "Display reference", exact: true }).check();
  await page.getByRole("checkbox", { name: "Date enrolled", exact: true }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Tick at least one detail to publish")).toHaveCount(0);
  await page.goto(`/deed-polls/${ids[customised]}/edit/enrolment`);
  await expect(page.getByRole("radio", { name: "Customise publication in The Gazette", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Display reference", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Date enrolled", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Type", exact: true })).not.toBeChecked();

  // A fresh browser session, since the simulator would sign the caseworker straight back in.
  await page.context().clearCookies();
  await signInAsTeamLeader(page);
  for (const list of [READY, `${READY}/batch`]) {
    await page.goto(list);
    await expect(page.locator("tbody tr").filter({ hasText: customised }).getByText("Customised publication", { exact: true })).toBeVisible();
    await expect(page.locator("tbody tr").filter({ hasText: transgenderMinor }).getByText("Customised publication")).toHaveCount(0);
    await accessible(page);
  }

  await page.goto(`${READY}/batch`);
  await page.getByRole("button", { name: `Review application ${customised}`, exact: true }).click();
  const withheld = page.locator('[data-gazette-sheet="withheld"]');
  await expect(withheld).toContainText("These details will be left blank on the Gazette sheet:");
  await expect(withheld.getByRole("listitem").filter({ hasText: "New forename" })).toHaveCount(1);
  await expect(withheld.getByRole("listitem").filter({ hasText: "Date enrolled" })).toHaveCount(0);
  await accessible(page);

  // A transgender minor needs no Customise: the first and middle names are blank whatever the choice.
  await page.goto(`${READY}/batch`);
  await page.getByRole("button", { name: `Review application ${transgenderMinor}`, exact: true }).click();
  const automatic = page.locator('[data-gazette-sheet="withheld"]');
  await expect(automatic.getByRole("listitem")).toHaveCount(4);
  for (const name of ["New forename", "New middle name", "Old forename", "Old middle name"]) {
    await expect(automatic.getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  }
  await accessible(page);
});

// Last in the file: sending a referral moves the mock's clock into a window, which no earlier journey depends on.
test("Team leader sees the Master directed changes tag on the ready list and the selection list, and only on the directed case", async ({ page, request }) => {
  // The Master this adds would break service-settings.spec.ts, which runs next and expects none, so the mock is reset after.
  test.slow();
  try {
    await directedTagJourney(page, request);
  } finally {
    await request.post(`${MOCK}/__mock/reset`);
  }
});

async function directedTagJourney(page: Page, request: APIRequestContext): Promise<void> {
  const suffix = Date.now().toString(36);
  const directedReference = `FLAG-DIRECTED-${suffix}`;
  const plainReference = `FLAG-PLAIN-${suffix}`;
  const caseIds: Record<string, string> = {};
  for (const reference of [directedReference, plainReference]) {
    const created = await request.post(`${MOCK}/__mock/cases`, {
      data: {
        type: "Adult",
        state: "Enroled",
        publishToLondonGazette: true,
        dateNoticeSentToLondonGazette: null,
        // Oldest first, so both rows sit on the first page whatever else the run has seeded.
        dateEnroled: "2019-01-01T00:00:00",
        displayReference: reference,
        newForename: "Flag",
        newSurname: "Journey"
      }
    });
    expect(created.status(), await created.text()).toBe(201);
    caseIds[reference] = (await created.json()).id;
  }
  const master = await newMaster(request, "flag", MOCK);
  const raised = await request.post(`${MOCK}/caseworker/cases/${caseIds[directedReference]}/referrals`, {
    headers: bearer({ sub: CASEWORKER_EMAIL }),
    data: { reasons: ["Minor", "MinorCourtOrder"], urgency: "Normal" }
  });
  expect(raised.status(), await raised.text()).toBe(201);
  const referralId: string = (await raised.json()).id;
  await sendToMaster(request, referralId, master.id, MOCK);
  const directed = await request.post(`${MOCK}/judicial/referrals/${referralId}/direction`, {
    headers: bearer({ sub: master.judge }),
    data: { decision: "Approved", changesToStandardPublication: true, directionsText: "Publish the last name only." }
  });
  expect(directed.status(), await directed.text()).toBe(200);

  await signInAsTeamLeader(page);
  await page.goto(READY);
  const directedRow = page.locator("tbody tr").filter({ hasText: directedReference });
  await expect(directedRow.getByText("Master directed changes", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: plainReference }).getByText("Master directed changes")).toHaveCount(0);
  await accessible(page);

  await page.goto(`${READY}/batch`);
  const selectionRow = page.locator("tbody tr").filter({ hasText: directedReference });
  await expect(selectionRow.getByText("Master directed changes", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: plainReference }).getByText("Master directed changes")).toHaveCount(0);
  await accessible(page);
}

test("Delivery Manager resends a sent batch, sees it in the history, and is told when the files are gone or the recipient changed", async ({
  page,
  request
}) => {
  test.slow();
  const kept = "00000000-0000-4000-8000-0000000000a1";
  const gone = "00000000-0000-4000-8000-0000000000a2";
  const notSent = "00000000-0000-4000-8000-0000000000a3";
  const day = 24 * 60 * 60 * 1000;
  for (const [batchId, state, filesAvailableUntil] of [
    [kept, "Sent", new Date(Date.now() + 30 * day).toISOString()],
    [gone, "Sent", new Date(Date.now() - day).toISOString()],
    [notSent, "NotSent", null]
  ] as const) {
    const seeded = await request.post(`${MOCK}/__mock/gazette-requests`, {
      data: {
        status: {
          batchId,
          state,
          submittedAt: "2026-10-01T12:00:00",
          submittedBy: "Request administrator",
          sentAt: state === "Sent" ? "2026-10-01T12:00:05" : null,
          caseCount: 1,
          recipientEmail: "gazette@example.com",
          recipientRevision: 1,
          adultCount: 1,
          minorCount: 0,
          filesAvailableUntil,
          resendCount: 0
        },
        cases: [{ caseId: `resend-case-${batchId}`, referenceNumber: `<resend-${state}-${batchId.slice(-2)}>` }]
      }
    });
    expect(seeded.status(), await seeded.text()).toBe(201);
  }
  await signInAsDeliveryManager(page);
  await page.goto(`${SETTINGS}#gazette-recipient`);
  await page.getByLabel("Recipient email address", { exact: true }).fill("resend-recipient@example.com");
  await page.getByRole("button", { name: "Save recipient", exact: true }).click();

  // Only a Sent batch with kept files offers the resend.
  await page.goto(`${READY}/requests/${notSent}`);
  await expect(page.getByRole("link", { name: "Resend this email", exact: true })).toHaveCount(0);
  await page.goto(`${READY}/requests/${gone}`);
  await expect(page.getByText("The spreadsheets are no longer kept, so this email cannot be resent here.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Resend this email", exact: true })).toHaveCount(0);

  await page.goto(`${READY}/requests/${kept}`);
  await expect(page.getByText("The spreadsheets are kept until", { exact: false })).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "Resend this email", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Resend the Gazette email");
  await expect(page.getByText("resend-recipient@example.com", { exact: true })).toBeVisible();
  await accessible(page);

  // The confirmation must be ticked before anything is sent.
  await page.getByRole("button", { name: "Resend email", exact: true }).click();
  await expect(page.getByText("Confirm the recipient before sending the email again").first()).toBeVisible();

  // A save elsewhere moves the recipient between viewing and confirming: nothing is sent and the new one is shown.
  const other = await page.context().newPage();
  await other.goto(`${SETTINGS}#gazette-recipient`);
  await other.getByLabel("Recipient email address", { exact: true }).fill("changed-recipient@example.com");
  await other.getByRole("button", { name: "Save recipient", exact: true }).click();
  await other.close();
  await page.getByRole("checkbox", { name: "I have checked the recipient and want to send this email again", exact: true }).check();
  await page.getByRole("button", { name: "Resend email", exact: true }).click();
  await expect(page.getByText("The recipient changed while you were reading this page.", { exact: false })).toBeVisible();
  await expect(page.getByText("changed-recipient@example.com", { exact: true })).toBeVisible();
  await accessible(page);

  await page.getByRole("checkbox", { name: "I have checked the recipient and want to send this email again", exact: true }).check();
  await page.getByRole("button", { name: "Resend email", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${READY}/requests/${kept}`));
  await expect(page.getByText("The email has been sent again.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Resends", exact: true })).toBeVisible();
  await expect(page.locator("tbody").getByRole("row").filter({ hasText: "changed-recipient@example.com" })).toHaveCount(1);
  await accessible(page);
  await page.goto(`${READY}/requests/${kept}?lng=cy`);
  await expect(page.getByRole("heading", { name: "Ailanfon", exact: true })).toBeVisible();
  await accessible(page);
});
