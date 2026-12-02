/**
 * The edit tab's direction notice, rendered rather than asserted through the model (plan
 * `docs/plans/20261201-referral-direction-warning.md`). Drives the real handler with persistence mocked, so what is
 * pinned is what a caseworker reads on the Enrolment tab: the Master's direction before the form, the GOV.UK warning
 * text only for a direction to change the standard publication, and a visible sentence when the referrals read fails.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FORM_TABS, findDeedPoll, findReferrals, InvalidInputError, updateDeedPoll } from "@hmcts/deed-poll";
import axe from "axe-core";
import { JSDOM } from "jsdom";
import nunjucks from "nunjucks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pageRequest, pageResponse } from "../../express-doubles.js";
import { addPathFilters } from "../../path-filters.js";
import { GET, POST } from "./[id]/edit/[tab].js";

vi.mock("@hmcts/deed-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hmcts/deed-poll")>()),
  findDeedPoll: vi.fn(),
  findReferrals: vi.fn(),
  updateDeedPoll: vi.fn()
}));

const STARTER_VIEWS = path.join(fileURLToPath(import.meta.url), "../../../../libs/express-govuk-starter/src");
const environment = nunjucks.configure(
  [
    path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", ".."),
    path.join(STARTER_VIEWS, "govuk-frontend/views"),
    path.join(STARTER_VIEWS, "cookies/views"),
    path.join(fileURLToPath(import.meta.url), "../../..", "pages")
  ],
  { autoescape: true }
);
addPathFilters(environment);

const found = {
  id: "case-1",
  displayReference: "KBDP2026-00001",
  type: "Adult",
  privacy: "Normal",
  state: "Received",
  migratedRecord: false,
  publishToLondonGazette: true,
  notes: [],
  witnesses: [{ id: "w-1" }, { id: "w-2" }],
  documents: []
};

const DECIDED = {
  id: "ref-1",
  state: "Decided",
  decision: "Approved",
  directionsText: "Publish the last name only.",
  changesToStandardPublication: true,
  decisionDate: new Date("2026-05-15T10:30:00Z"),
  decidedBy: "Master Wren"
};

const WARNING = 'class="govuk-warning-text"';
const STILL_SET = "This application is still set to be published in full in the London Gazette.";

// Content pair first, the handler's own values over it — `renderInterceptorMiddleware`'s order.
const html = (model: Record<string, unknown>): string => environment.render("deed-polls/edit.njk", { ...(model.en as object), ...model });

async function page(tab = "enrolment"): Promise<string> {
  const res = pageResponse();
  await GET(pageRequest({ params: { id: "case-1", tab }, accessToken: "caseworker-token" }), res);
  return html(res.render.mock.calls[0][1]);
}

describe("edit tab direction notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findDeedPoll).mockResolvedValue(found as never);
    vi.mocked(findReferrals).mockResolvedValue([DECIDED] as never);
  });

  it("should show the Master's direction before the form on the Enrolment tab", async () => {
    const markup = await page();

    expect(markup).toContain("Direction from the Master");
    expect(markup).toContain('href="/deed-polls/case-1/referrals/ref-1"');
    expect(markup.indexOf('data-direction-notice="shown"')).toBeLessThan(markup.indexOf('<form method="post" action="/deed-polls/case-1/edit/enrolment"'));
  });

  it("should draw nothing when the case has no direction", async () => {
    vi.mocked(findReferrals).mockResolvedValue([] as never);

    const markup = await page();

    expect(markup).not.toContain("data-direction-notice");
    expect(markup).not.toContain(WARNING);
  });

  it("should draw the warning text with the direction and the still-set line when the Master directed changes", async () => {
    const markup = await page();

    const warning = markup.slice(markup.indexOf(WARNING), markup.indexOf("</div>", markup.indexOf(WARNING)));
    expect(warning).toContain('<span class="govuk-visually-hidden">Warning</span>');
    expect(warning).toContain("The Master directed changes to the standard publication in the London Gazette.");
    expect(warning).toContain("Publish the last name only.");
    expect(warning).toContain(STILL_SET);
  });

  it.each([false, null])("should draw no warning when the publication answer is %s", async (answer) => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, changesToStandardPublication: answer }] as never);

    const markup = await page();

    expect(markup).toContain("Direction from the Master");
    expect(markup).not.toContain(WARNING);
  });

  it("should leave out the still-set line when the case is not set to publish", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...found, publishToLondonGazette: false } as never);

    const markup = await page();

    expect(markup).toContain(WARNING);
    expect(markup).not.toContain(STILL_SET);
  });

  it("should escape the Master's directions", async () => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, directionsText: '<script>alert("x")</script>' }] as never);

    const markup = await page();

    expect(markup).not.toContain('<script>alert("x")</script>');
    expect(markup).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });

  it("should say the directions could not be loaded when the referrals read fails, and still draw the form", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findReferrals).mockRejectedValue(new Error("deed-poll-api call failed (unavailable)"));

    const markup = await page();

    expect(markup).toContain("Referral directions could not be loaded.");
    expect(markup).toContain('href="/deed-polls/case-1#referrals"');
    expect(markup).toContain('action="/deed-polls/case-1/edit/enrolment"');
  });

  it("should carry the notice onto a refused save of the Enrolment tab", async () => {
    vi.mocked(updateDeedPoll).mockRejectedValue(new InvalidInputError("refused", []));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = pageResponse();

    await POST(pageRequest({ params: { id: "case-1", tab: "enrolment" }, body: {}, accessToken: "caseworker-token" }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(html(res.render.mock.calls[0][1])).toContain(WARNING);
  });

  it("should make no referrals call on any other tab", async () => {
    for (const tab of FORM_TABS.filter((each) => each.id !== "enrolment")) {
      const markup = await page(tab.id);

      expect(markup).not.toContain("data-direction-notice");
    }

    expect(findReferrals).not.toHaveBeenCalled();
  });

  // axe-core over jsdom is slow under coverage; see the management information page's note.
  it("should have no axe violations with the warning drawn", { timeout: 30_000 }, async () => {
    const dom = new JSDOM(await page(), { runScripts: "outside-only" });
    dom.window.eval(axe.source);
    const main = dom.window.document.getElementById("main-content");
    if (!main) throw new Error("no main-content");

    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
    dom.window.close();

    expect(results.violations.map((each) => each.id)).toEqual([]);
  });
});
