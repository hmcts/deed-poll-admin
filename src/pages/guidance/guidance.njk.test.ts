/**
 * The Guidance list and one guide, rendered from the real handlers (plan `docs/plans/20261207-staff-guidance.md`,
 * Task 2). The shipped content arrives in Tasks 3 and 4, so these pages are driven by fixture guides: what is pinned
 * here is the rendering and the per-guide access, not the wording.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NotFoundError } from "@hmcts/deed-poll";
import axe from "axe-core";
import { JSDOM } from "jsdom";
import nunjucks from "nunjucks";
import { describe, expect, it, vi } from "vitest";
import { type PageRequestOptions, pageRequest, pageResponse } from "../../express-doubles.js";
import type { Guide } from "../../guidance/guide.js";
import { GUIDANCE_UNDER_REVIEW } from "../../guidance/render.js";
import { addPathFilters } from "../../path-filters.js";
import { GET as GET_GUIDE } from "./[slug].js";
import { GET as GET_LIST } from "./index.js";

const FIXTURES = vi.hoisted(() => {
  const casework: Guide = {
    slug: "add-a-document",
    title: "Add a document",
    summary: "Upload a document <b>to a case</b>.",
    audience: "staff",
    contexts: ["case-documents"],
    order: 1,
    blocks: [
      { kind: "heading", text: "Before you start" },
      { kind: "paragraph", text: "Check the file <script>alert(1)</script> first." },
      { kind: "list", items: ["A PDF", "A Word document"] },
      { kind: "steps", items: ["Open the Documents tab", "Choose Upload"] },
      { kind: "table", caption: "Document types", head: ["Type", "Use"], rows: [["Enrolled Deed", "The sealed deed"]] },
      { kind: "callout", variant: "inset", text: "Scans are PDF files." },
      { kind: "callout", variant: "warning", text: "Do not upload the applicant's passport." }
    ]
  };
  const gazette: Guide = {
    slug: "send-a-gazette-batch",
    title: "Send a Gazette batch",
    summary: "Review and send the ready cases.",
    audience: "staff",
    requires: "ACCESS_GAZETTE" as Guide["requires"],
    contexts: ["gazette"],
    order: 11,
    provisional: true,
    blocks: [{ kind: "paragraph", text: "Four workbooks are sent." }]
  };
  const master: Guide = {
    slug: "give-a-direction",
    title: "Give a direction",
    summary: "Decide a referral.",
    audience: "judicial",
    contexts: ["direction"],
    order: 16,
    blocks: [{ kind: "paragraph", text: "Choose Approved or Rejected." }]
  };
  return { casework, gazette, master };
});

vi.mock("../../guidance/content/index.js", () => ({ GUIDES: [FIXTURES.casework, FIXTURES.gazette, FIXTURES.master] }));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STARTER_VIEWS = path.join(HERE, "../../../libs/express-govuk-starter/src");
const environment = nunjucks.configure(
  [
    path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", ".."),
    path.join(STARTER_VIEWS, "govuk-frontend/views"),
    path.join(STARTER_VIEWS, "cookies/views"),
    path.join(HERE, "..")
  ],
  { autoescape: true }
);
addPathFilters(environment);

/** English only, so the model is rendered as it is: there is no `en`/`cy` pair to spread. */
function render(handler: typeof GET_LIST, options: PageRequestOptions): string {
  const res = pageResponse();
  handler(pageRequest(options), res);
  const [view, model] = res.render.mock.calls[0] as [string, Record<string, unknown>];
  return environment.render(`${view}.njk`, model);
}

const list = (options: PageRequestOptions) => render(GET_LIST, options);
const guide = (slug: string, options: PageRequestOptions) => render(GET_GUIDE, { ...options, params: { slug } });

describe("the Guidance list", () => {
  it("should show a caseworker the casework guides only, linked by slug", () => {
    const page = list({ persona: "caseworker" });

    expect(page).toContain('<h1 class="govuk-heading-l">Guidance</h1>');
    expect(page).toContain("Working on applications");
    expect(page).toContain('href="/guidance/add-a-document"');
    expect(page).not.toContain("Send a Gazette batch");
    expect(page).not.toContain("Give a direction");
  });

  it("should show a Team leader the Gazette guide in its own group, with the provisional tag", () => {
    const page = list({ teamLeader: true });

    expect(page).toContain("Team leader and Delivery Manager tasks");
    expect(page).toContain('href="/guidance/send-a-gazette-batch"');
    expect(page).toContain("Provisional: not yet approved by the business");
    expect(page).not.toContain("Master tasks");
  });

  it("should show a judge only the Master guides", () => {
    const page = list({ persona: "judge" });

    expect(page).toContain("Master tasks");
    expect(page).toContain('href="/guidance/give-a-direction"');
    expect(page).not.toContain("Working on applications");
    expect(page).not.toContain("add-a-document");
    expect(page).not.toContain("send-a-gazette-batch");
  });

  it("should show a user with staff and judicial access both", () => {
    const page = list({ persona: "caseworker", judicial: true });

    expect(page).toContain('href="/guidance/add-a-document"');
    expect(page).toContain('href="/guidance/give-a-direction"');
  });

  it("should say there is nothing to read rather than draw an empty page when no guide is visible", () => {
    const page = list({ persona: "none" });

    expect(page).toContain("There is no guidance for your role yet.");
    expect(page).not.toContain('href="/guidance/');
  });

  it("should show the under-review banner", () => {
    expect(list({ persona: "caseworker" })).toContain(GUIDANCE_UNDER_REVIEW);
  });

  it("should escape a summary rather than render it as markup", () => {
    const page = list({ persona: "caseworker" });

    expect(page).toContain("Upload a document &lt;b&gt;to a case&lt;/b&gt;.");
    expect(page).not.toContain("<b>to a case</b>");
  });
});

describe("one guide", () => {
  it("should render every kind of block, escaped", () => {
    const page = guide("add-a-document", { persona: "caseworker" });

    expect(page).toContain('<h2 class="govuk-heading-m">Before you start</h2>');
    expect(page).toContain("Check the file &lt;script&gt;alert(1)&lt;/script&gt; first.");
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).toMatch(/<ul class="govuk-list govuk-list--bullet">\s*<li>A PDF<\/li><li>A Word document<\/li>/);
    expect(page).toMatch(/<ol class="govuk-list govuk-list--number">\s*<li>Open the Documents tab<\/li><li>Choose Upload<\/li>/);
    expect(page).toContain("Document types");
    expect(page).toMatch(/<th scope="col" class="govuk-table__header">\s*Type\s*<\/th>/);
    expect(page).toMatch(/<td class="govuk-table__cell">\s*Enrolled Deed\s*<\/td>/);
    expect(page).toMatch(/govuk-inset-text[^>]*>\s*Scans are PDF files\./);
    expect(page).toContain("govuk-warning-text");
    expect(page).toContain("Do not upload the applicant&#39;s passport.");
  });

  it("should show the under-review banner and a back link to the list", () => {
    const page = guide("add-a-document", { persona: "caseworker" });

    expect(page).toContain(GUIDANCE_UNDER_REVIEW);
    expect(page).not.toContain("being tested with caseworkers");
    expect(page).toContain('<a href="/guidance" class="govuk-back-link">All guidance</a>');
  });

  it("should send the back link to the page and tab the guide was opened from", () => {
    const page = render(GET_GUIDE, { persona: "caseworker", params: { slug: "add-a-document" }, query: { from: "/deed-polls/case-1#documents" } });

    expect(page).toContain('<a href="/deed-polls/case-1#documents" class="govuk-back-link">Back</a>');
  });

  it("should fall back to the list when the place to return to is not a page in this service", () => {
    const page = render(GET_GUIDE, { persona: "caseworker", params: { slug: "add-a-document" }, query: { from: "https://example.com/deed-polls" } });

    expect(page).toContain('<a href="/guidance" class="govuk-back-link">All guidance</a>');
    expect(page).not.toContain("example.com");
  });

  it("should tag a provisional guide on its page", () => {
    expect(guide("send-a-gazette-batch", { teamLeader: true })).toContain("Provisional: not yet approved by the business");
    expect(guide("add-a-document", { persona: "caseworker" })).not.toContain("Provisional");
  });

  it.each([
    ["a caseworker asks for a guide that needs ACCESS_GAZETTE", "send-a-gazette-batch", { persona: "caseworker" as const }],
    ["a caseworker asks for a Master guide", "give-a-direction", { persona: "caseworker" as const }],
    ["a judge asks for a staff guide", "add-a-document", { persona: "judge" as const }],
    ["anyone asks for a slug that does not exist", "no-such-guide", { deliveryManager: true }]
  ])("should be a 404 naming no guide when %s", (_case, slug, options) => {
    const res = pageResponse();

    const act = () => GET_GUIDE(pageRequest({ ...options, params: { slug } }), res);

    expect(act).toThrow(NotFoundError);
    expect(act).toThrow("Guide not found");
    expect(res.render).not.toHaveBeenCalled();
  });

  it("should let a Team leader read the Gazette guide, which ACCESS_GAZETTE admits", () => {
    expect(guide("send-a-gazette-batch", { teamLeader: true })).toContain('<h1 class="govuk-heading-l">Send a Gazette batch</h1>');
  });
});

// axe-core over jsdom is slow under coverage, as the management information page's test found.
describe("guidance accessibility", { timeout: 30_000 }, () => {
  it.each([
    ["the list", () => list({ persona: "caseworker", teamLeader: true, judicial: true })],
    ["a guide with every block", () => guide("add-a-document", { persona: "caseworker" })],
    ["a provisional guide", () => guide("send-a-gazette-batch", { teamLeader: true })]
  ])("should have no axe violations on %s", async (_page, page) => {
    expect(await axeViolations(page())).toEqual([]);
  });
});

/**
 * axe-core over the page's main content in jsdom. The layout's shared strings are not loaded here, so the header and
 * footer are left to the browser suite, as is colour contrast, which jsdom cannot compute without layout.
 */
async function axeViolations(markup: string): Promise<{ id: string; nodes: string[] }[]> {
  const dom = new JSDOM(markup, { runScripts: "outside-only" });
  dom.window.eval(axe.source);
  const main = dom.window.document.getElementById("main-content");
  if (!main) throw new Error("no main-content");
  const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
  dom.window.close();
  return results.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.html) }));
}
