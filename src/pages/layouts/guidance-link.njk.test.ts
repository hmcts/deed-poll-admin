/**
 * The contextual "Help with …" link (plan `docs/plans/20261207-staff-guidance.md`, Task 5): how the partial draws one
 * guide and several, and where it is placed. Which guides a user is given is pinned in `src/guidance/navigation.test.ts`;
 * the case page and the settings page render it with the real middleware in their own template tests.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FORM_TABS } from "@hmcts/deed-poll";
import axe from "axe-core";
import { JSDOM } from "jsdom";
import nunjucks from "nunjucks";
import { describe, expect, it } from "vitest";
import { GUIDE_CONTEXTS, type GuideContext } from "../../guidance/guide.js";
import type { GuidanceHelpView } from "../../guidance/render.js";

const PAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const environment = nunjucks.configure([PAGES], { autoescape: true });

const ONE: GuidanceHelpView = {
  "case-documents": {
    label: "Help with supporting documents",
    newTabText: "(opens in new tab)",
    guides: [{ href: "/guidance/checking-a-new-application", title: "Checking a <new> application" }]
  }
};
const SEVERAL: GuidanceHelpView = {
  "case-referrals": {
    label: "Help with referrals",
    newTabText: "(opens in new tab)",
    guides: [
      { href: "/guidance/raising-a-referral", title: "Raising a referral" },
      { href: "/guidance/when-the-master-has-given-a-direction", title: "When the Master has given a direction" }
    ]
  }
};

/**
 * Where each place's link is drawn. The case page's tabs are not here: `detail.njk` derives each tab's context from its
 * id, which the last test below pins against the form's tabs.
 */
const PLACEMENTS: Record<Exclude<GuideContext, `case-${string}`>, { template: string; newTab: boolean }> = {
  "referral-raise": { template: "deed-polls/referral-form.njk", newTab: true },
  "referral-detail": { template: "deed-polls/referral-detail.njk", newTab: false },
  "referral-queue": { template: "deed-polls/referrals/index.njk", newTab: true },
  gazette: { template: "deed-polls/gazette/index.njk", newTab: false },
  "gazette-batch": { template: "deed-polls/gazette/batch.njk", newTab: true },
  "gazette-requests": { template: "deed-polls/gazette/requests/index.njk", newTab: false },
  settings: { template: "deed-polls/settings/index.njk", newTab: true },
  "my-referrals": { template: "judicial/referrals/mine.njk", newTab: false },
  "judicial-referral": { template: "judicial/referrals/referral.njk", newTab: false },
  direction: { template: "judicial/referrals/direction-form.njk", newTab: true }
};

describe("guidance link partial", () => {
  it("should draw one guide as one link whose text names the section", () => {
    const links = anchors(draw(ONE, "case-documents"));

    expect(links).toEqual([{ name: "Help with supporting documents", href: "/guidance/checking-a-new-application", target: null }]);
  });

  it("should give every link to several guides an accessible name that says what it is help with", () => {
    const markup = draw(SEVERAL, "case-referrals");

    expect(anchors(markup).map((link) => link.name)).toEqual([
      "Help with referrals: Raising a referral",
      "Help with referrals: When the Master has given a direction"
    ]);
    expect(markup).toContain("Help with referrals:</p>");
  });

  it("should open the guide in a new tab, and say so, when asked to on a page holding a form", () => {
    const [link] = anchors(draw(ONE, "case-documents", true));

    expect(link).toEqual({
      name: "Help with supporting documents (opens in new tab)",
      href: "/guidance/checking-a-new-application",
      target: "_blank"
    });
    expect(draw(ONE, "case-documents", true)).toContain('rel="noreferrer noopener"');
  });

  it("should send the page it is on, and the case tab, as the guide's place to return to", () => {
    const help = { "case-referrals": { ...SEVERAL["case-referrals"], returnTo: "/deed-polls/case-1" } } as GuidanceHelpView;

    const hrefs = anchors(
      environment.renderString(
        '{% from "layouts/guidance-link.njk" import guidanceLink %}{{ guidanceLink(guidanceHelp, "case-referrals", { returnTab: "referrals" }) }}',
        { guidanceHelp: help }
      )
    ).map((link) => link.href);

    expect(hrefs).toEqual([
      "/guidance/raising-a-referral?from=%2Fdeed-polls%2Fcase-1%23referrals",
      "/guidance/when-the-master-has-given-a-direction?from=%2Fdeed-polls%2Fcase-1%23referrals"
    ]);
  });

  it("should send no place to return to from a link that opens in a new tab, whose page stays open", () => {
    const help = { "case-documents": { ...ONE["case-documents"], returnTo: "/deed-polls/gazette" } } as GuidanceHelpView;

    expect(anchors(draw(help, "case-documents", true))[0]?.href).toBe("/guidance/checking-a-new-application");
    expect(anchors(draw(help, "case-documents"))[0]?.href).toBe("/guidance/checking-a-new-application?from=%2Fdeed-polls%2Fgazette");
  });

  it("should escape what it is given", () => {
    const markup = draw(
      { "case-documents": { ...ONE["case-documents"], guides: [...SEVERAL["case-referrals"].guides, ...ONE["case-documents"].guides] } } as GuidanceHelpView,
      "case-documents"
    );

    expect(markup).toContain("Checking a &lt;new&gt; application");
  });

  it.each([
    ["a place with no guide for this user", ONE, "case-notes"],
    ["a user with no guide at all", undefined, "case-documents"]
  ])("should draw nothing for %s", (_case, help, context) => {
    expect(draw(help, context as GuideContext).trim()).toBe("");
  });

  it("should have no axe violations with one guide or several", { timeout: 30_000 }, async () => {
    expect(await axeViolations(`${draw(ONE, "case-documents", true)}${draw(SEVERAL, "case-referrals")}`)).toEqual([]);
  });
});

describe("guidance link placement", () => {
  it.each(Object.entries(PLACEMENTS))("should draw the %s link on its page, below the heading", (context, { template, newTab }) => {
    const source = readFileSync(path.join(PAGES, template), "utf8");
    const call = `{{ guidanceLink(guidanceHelp, "${context}"${newTab ? ", { newTab: true }" : ""}) }}`;

    expect(source).toContain('{% from "layouts/guidance-link.njk" import guidanceLink %}');
    expect(source).toContain(call);
    expect(source.indexOf(call)).toBeGreaterThan(source.indexOf("<h1"));
  });

  it("should give every context a page, so no guide's context links from nowhere", () => {
    const caseContexts = new Set(FORM_TABS.map((tab) => (tab.id === "return" || tab.id === "refund" ? "case-return-refund" : `case-${tab.id}`)));

    expect(GUIDE_CONTEXTS.filter((context) => !(context in PLACEMENTS) && !caseContexts.has(context))).toEqual([]);
  });

  it("should derive each case tab's context from its id, Return and Refund sharing one", () => {
    const source = readFileSync(path.join(PAGES, "deed-polls/detail.njk"), "utf8");

    expect(source).toContain(
      '{{ guidanceLink(guidanceHelp, "case-return-refund" if tab.id == "return" or tab.id == "refund" else "case-" + tab.id, { returnTab: tab.id }) }}'
    );
  });
});

function draw(help: GuidanceHelpView | undefined, context: GuideContext, newTab = false): string {
  return environment.renderString(
    `{% from "layouts/guidance-link.njk" import guidanceLink %}{{ guidanceLink(guidanceHelp, context${newTab ? ", { newTab: true }" : ""}) }}`,
    { guidanceHelp: help, context }
  );
}

/** Each link's text content, which with the hidden span included is its accessible name. */
function anchors(markup: string): { name: string; href: string | null; target: string | null }[] {
  const { document } = new JSDOM(markup).window;
  return [...document.querySelectorAll("a")].map((a) => ({
    name: (a.textContent ?? "").replace(/\s+/g, " ").trim(),
    href: a.getAttribute("href"),
    target: a.getAttribute("target")
  }));
}

async function axeViolations(markup: string): Promise<{ id: string; nodes: string[] }[]> {
  const dom = new JSDOM(`<!doctype html><html lang="en"><head><title>t</title></head><body><main id="main">${markup}</main></body></html>`, {
    runScripts: "outside-only"
  });
  dom.window.eval(axe.source);
  const main = dom.window.document.getElementById("main");
  if (!main) throw new Error("no main");
  const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
  dom.window.close();
  return results.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.html) }));
}
