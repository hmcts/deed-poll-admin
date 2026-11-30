/**
 * The upload form's browser check and gateway fallback, end to end (plan 20261119-upload-precheck-and-gateway-fallback).
 *
 * One journey, as `.claude/rules/e2e-testing.md` asks: a PDF with scripts is refused in the browser and never sent,
 * a gateway failure in front of admin (Front Door's 502, simulated with `page.route`) keeps the caseworker on the form
 * with this service's words, and a clean PDF then uploads to the case's documents. What only a browser shows here is
 * the real `fetch`, `FormData`, `File.arrayBuffer` and the type-ahead's submit listener running before this one; the
 * rule and answer matrices are `upload-content-check.test.ts`'s and `upload-precheck.test.ts`'s.
 *
 * Run with `yarn test:upload`, with Redis and the IDAM simulator up (see the config).
 */
import { AxeBuilder } from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { signInAsCaseworker } from "./idam-session.js";

const MOCK = "http://localhost:3221";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const ACTIVE_PDF = "The selected PDF contains scripts or attached files, so it cannot be uploaded";
const FALLBACK = "The file could not be uploaded. Try again. If it is a PDF or Word document, it may contain scripts, macros or attached files";
const RESAVE_HELP = "Ask the applicant for a copy without them if you can.";

test("caseworker is stopped before sending a PDF with scripts, kept on the form by a gateway failure, then uploads a clean copy", async ({ page, request }) => {
  // Arrange
  const caseId = await seedCase(request);
  await signInAsCaseworker(page);
  const uploads: string[] = [];
  page.on("request", (sent) => {
    if (sent.method() === "POST" && sent.url().includes("/documents/upload")) uploads.push(sent.url());
  });
  await page.goto(`/deed-polls/${caseId}/documents/upload`);
  await chooseType(page, "Birth certificate");

  // Act: a PDF with a script action
  await page.getByLabel("Choose a file").setInputFiles(pdf("scripted.pdf", "/OpenAction << /S /JavaScript /JS (app.alert(1)) >>"));
  await page.getByRole("button", { name: "Upload" }).click();

  // Assert: refused in api's words, with the help, and nothing sent
  await expect(page.locator(".govuk-error-summary")).toContainText(ACTIVE_PDF);
  await expect(page.locator("#file-error")).toContainText(ACTIVE_PDF);
  await expect(page.getByText(RESAVE_HELP)).toBeVisible();
  await expect(page.locator(".govuk-error-summary")).toBeFocused();
  expect(uploads).toEqual([]);
  await accessible(page);

  // Act: a clean PDF, while whatever is in front of admin answers with its own error page
  await page.route("**/documents/upload", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad Gateway</body></html>" })
      : route.continue()
  );
  await page.getByLabel("Choose a file").setInputFiles(pdf("clean.pdf", "/Type /Catalog"));
  await page.getByRole("button", { name: "Upload" }).click();

  // Assert: the form stays, with this service's sentence and the help, and the earlier error is gone
  await expect(page.locator("#file-error")).toContainText(FALLBACK);
  await expect(page.locator("#file-error")).not.toContainText(ACTIVE_PDF);
  await expect(page.getByText(RESAVE_HELP)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upload a document");
  await expect(page.getByRole("button", { name: "Upload" })).toBeEnabled();
  expect(uploads).toHaveLength(1);

  // Act: the gateway recovers and the caseworker tries again
  await page.unroute("**/documents/upload");
  await page.getByRole("button", { name: "Upload" }).click();

  // Assert: the document is filed, as a plain post would leave it
  await expect(page).toHaveURL(`/deed-polls/${caseId}#documents`);
  await expect(page.locator("#documents")).toContainText("clean.pdf");
});

async function chooseType(page: Page, name: string): Promise<void> {
  const type = page.getByRole("combobox", { name: "Document type" });
  await type.fill(name.slice(0, 5));
  await page.getByRole("option", { name }).click();
  await expect(type).toHaveValue(name);
}

function pdf(name: string, body: string) {
  return { name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7\n1 0 obj << ${body} >> endobj\n%%EOF\n`) };
}

async function seedCase(request: APIRequestContext): Promise<string> {
  const created = await request.post(`${MOCK}/__mock/cases`, {
    data: {
      type: "Adult",
      state: "Received",
      displayReference: `KBDP2026-U${String(Date.now()).slice(-5)}`,
      dateReceived: "2026-07-01T00:00:00.000",
      oldForename: "Ines",
      oldSurname: "Kowalski",
      newForename: "Ines",
      newSurname: "Nakamura"
    }
  });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).id;
}

async function accessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}
