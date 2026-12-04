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
    const customiseRadio = dom.window.document.querySelector<HTMLInputElement>('input[name="gazettePublication"][value="Customise"]');
    if (!customiseRadio?.id) throw new Error("no Customise radio");
    const main = dom.window.document.getElementById("main-content");
    if (!main) throw new Error("no main-content");

    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
    dom.window.close();

    expect(results.violations.map((each) => each.id)).toEqual([]);
  });
});

describe("edit tab Gazette publication choice", () => {
  const CUSTOMISED = { ...found, gazettePublication: "Customise", gazetteDetails: [1, 7] };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findDeedPoll).mockResolvedValue(CUSTOMISED as never);
    vi.mocked(findReferrals).mockResolvedValue([] as never);
  });

  const document = (markup: string) => new JSDOM(markup).window.document;

  it("should draw three radios in the business's words, with the stored choice checked and the details revealed under Customise", async () => {
    const doc = document(await page());

    const radios = [...doc.querySelectorAll<HTMLInputElement>('input[name="gazettePublication"]')];
    expect(radios.map((radio) => radio.value)).toEqual(["Publish", "DoNotPublish", "Customise"]);
    expect(radios.find((radio) => radio.checked)?.value).toBe("Customise");
    expect(doc.body.textContent).toContain("Please tick the option that applies for publication in The Gazette");
    expect(doc.body.textContent).toContain("If Customise publication is selected, please tick the details that should be published in The Gazette");
    const ticks = [...doc.querySelectorAll<HTMLInputElement>('input[name="gazetteDetails"]')];
    expect(ticks).toHaveLength(27);
    expect(ticks.filter((tick) => tick.checked).map((tick) => tick.value)).toEqual(["1", "7"]);
    expect(doc.querySelector(".govuk-radios__conditional")?.contains(ticks[0])).toBe(true);
  });

  it("should give every detail checkbox its own id, so each keeps its own label", async () => {
    const doc = document(await page());

    const ticks = [...doc.querySelectorAll<HTMLInputElement>('input[name="gazetteDetails"]')];
    expect(new Set(ticks.map((tick) => tick.id)).size).toBe(ticks.length);
    for (const tick of ticks) expect(doc.querySelector(`label[for="${tick.id}"]`)).not.toBeNull();
  });

  it("should sit under Days received to enrolled and draw the details once, not as a field of their own", async () => {
    const markup = await page();

    expect(markup.indexOf("Days received to enrolled")).toBeLessThan(markup.indexOf("Publication in The Gazette"));
    expect(markup.match(/Details to publish in The Gazette/g)).toBeNull();
  });

  it("should offer a minor no marital status or applicant address, and a transgender minor no first or middle names, saying why", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...CUSTOMISED, type: "MinorTransgender", gazetteDetails: [7] } as never);

    const doc = document(await page());

    const values = [...doc.querySelectorAll<HTMLInputElement>('input[name="gazetteDetails"]')].map((tick) => tick.value);
    for (const code of ["5", "6", "8", "9", "11", "15", "16", "17", "18", "19"]) expect(values).not.toContain(code);
    expect(values).toContain("27");
    expect(doc.body.textContent).toContain("First and middle names are never published for a transgender minor.");
  });

  it("should not say it for an adult", async () => {
    expect(await page()).not.toContain("never published for a transgender minor");
  });

  it("should not draw the Referral tab's old Publish to Gazette tick-box on any tab", async () => {
    for (const tab of FORM_TABS.filter((t) => !t.subgrid).map((t) => t.id)) {
      expect(await page(tab)).not.toContain("publishToLondonGazette");
    }
  });

  it("should show an empty Customise as an error on the first tick, which the summary links to", async () => {
    const res = pageResponse();
    await POST(pageRequest({ params: { id: "case-1", tab: "enrolment" }, body: { gazettePublication: "Customise" }, accessToken: "caseworker-token" }), res);

    const doc = document(html(res.render.mock.calls[0][1]));

    expect(updateDeedPoll).not.toHaveBeenCalled();
    expect(doc.querySelector('.govuk-error-summary a[href="#gazetteDetails"]')?.textContent).toContain("Tick at least one detail to publish");
    expect(doc.querySelector("#gazetteDetails-error")?.textContent).toContain("Tick at least one detail to publish");
    expect(doc.getElementById("gazetteDetails")).not.toBeNull();
  });

  it("should redraw a refused save as submitted", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...found, gazettePublication: "Publish", gazetteDetails: [] } as never);
    const res = pageResponse();
    await POST(
      pageRequest({
        params: { id: "case-1", tab: "enrolment" },
        body: { gazettePublication: "Customise", gazetteDetails: ["3"], "dateEnroled-day": "99", "dateEnroled-month": "1", "dateEnroled-year": "2026" },
        accessToken: "caseworker-token"
      }),
      res
    );

    const doc = document(html(res.render.mock.calls[0][1]));

    expect(doc.querySelector<HTMLInputElement>('input[name="gazettePublication"]:checked')?.value).toBe("Customise");
    expect([...doc.querySelectorAll<HTMLInputElement>('input[name="gazetteDetails"]:checked')].map((tick) => tick.value)).toEqual(["3"]);
  });

  // The conditional reveal's upstream waiver: govuk-frontend sets aria-expanded on the radio, which axe reports as
  // aria-allowed-attr. Same rule and element the Master's decision waives in judicial.spec.ts.
  it("should have no axe violations beyond the upstream reveal waiver", { timeout: 30_000 }, async () => {
    const dom = new JSDOM(await page(), { runScripts: "outside-only" });
    dom.window.eval(axe.source);
    const main = dom.window.document.getElementById("main-content");
    if (!main) throw new Error("no main-content");

    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
    dom.window.close();

    const unexpected = results.violations.filter(
      (each) => !(each.id === "aria-allowed-attr" && each.nodes.every((node) => node.target.join(" ") === `#${customiseRadio.id}`))
    );
    expect(unexpected.map((each) => each.id)).toEqual([]);
  });
});
