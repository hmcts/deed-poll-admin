/**
 * What the Guidance pages draw (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 3, 8 and 11).
 *
 * **English only, on purpose** (Steve, 2026-12-07): staff guidance is not translated, so the chrome text sits in
 * `COPY` rather than in `en`/`cy` pairs, and neither this directory nor `src/pages/guidance` is on the Welsh
 * extractor's `INCLUDE`. Every value here is text: the templates escape it like any other `{{ }}`, and the GOV.UK
 * macros are only ever given `text`, never `html`.
 */
import { pathSegment } from "../path-segment.js";
import type { Guide, GuideBlock, GuideContext } from "./guide.js";
import { returnPath } from "./return-path.js";

/** Removed after AAT sign-off (plan Task 8). */
export const GUIDANCE_UNDER_REVIEW = "This guidance is being tested with caseworkers. Tell your Team leader if something does not match what you do.";

export const GUIDANCE_PATH = "/guidance";

export const COPY = {
  listTitle: "Guidance",
  listIntro: "How to do the tasks in this service. You see the guidance for the work your role does.",
  noGuides: "There is no guidance for your role yet.",
  allGuidance: "All guidance",
  back: "Back",
  provisional: "Provisional: not yet approved by the business",
  underReviewTitle: "Important",
  underReview: GUIDANCE_UNDER_REVIEW,
  navigation: "Guidance",
  opensInNewTab: "(opens in new tab)"
};

/**
 * The section each place's link names, so its accessible name says what the help is about ("Help with supporting
 * documents"), never "Help" alone. A `Record` over the closed union, so a new context cannot ship without one.
 */
const HELP_SECTIONS: Record<GuideContext, string> = {
  "case-application": "the application",
  "case-documents": "supporting documents",
  "case-emails": "emails",
  "case-signature": "the signature",
  "case-referrals": "referrals",
  "case-enrolment": "enrolment",
  "case-return-refund": "returns and refunds",
  "case-notes": "notes",
  "referral-raise": "raising a referral",
  "referral-detail": "this referral",
  "referral-queue": "sending referrals",
  gazette: "the Gazette",
  "gazette-batch": "the Gazette batch",
  "gazette-requests": "Gazette requests",
  settings: "service settings",
  "my-referrals": "your referrals",
  "judicial-referral": "this referral",
  direction: "the direction"
};

/** The list's groups, in the order they are drawn. Derived from each guide's one access rule, never a role. */
const GROUPS = [
  { id: "casework", heading: "Working on applications", includes: (guide: Guide) => guide.audience === "staff" && guide.requires === undefined },
  {
    id: "team-leader-delivery-manager",
    heading: "Team leader and Delivery Manager tasks",
    includes: (guide: Guide) => guide.audience === "staff" && guide.requires !== undefined
  },
  { id: "master", heading: "Master tasks", includes: (guide: Guide) => guide.audience === "judicial" }
];

/** The guides grouped by task, each group in list order; a group with nothing in it is left out. */
export function guidanceListView(guides: readonly Guide[]): GuidanceGroupView[] {
  return GROUPS.map(({ id, heading, includes }) => ({
    id,
    heading,
    guides: guides
      .filter(includes)
      .map((guide) => ({ slug: guide.slug, title: guide.title, summary: guide.summary, isProvisional: guide.provisional === true }))
  })).filter((group) => group.guides.length > 0);
}

/**
 * Each place's contextual link, for `src/pages/layouts/guidance-link.njk`. Only the places with a guide this user may
 * read are present, so a missing key is what tells the partial to draw nothing.
 *
 * `currentPath` is the page drawing the links. When `returnPath` accepts it, each link carries it in `returnTo`, for
 * the partial to send as the guide's `?from=` (with the case page's tab added), so the guide's back link comes back.
 */
export function guidanceHelpView(guides: readonly Guide[], currentPath?: string): GuidanceHelpView {
  const returnTo = returnPath(currentPath);
  return Object.fromEntries(
    (Object.keys(HELP_SECTIONS) as GuideContext[]).flatMap((context) => {
      const linked = guides.filter((guide) => guide.contexts.includes(context));
      if (linked.length === 0) return [];
      const help: GuidanceHelp = {
        label: `Help with ${HELP_SECTIONS[context]}`,
        newTabText: COPY.opensInNewTab,
        ...(returnTo === null ? {} : { returnTo }),
        guides: linked.map((guide) => ({ href: `${GUIDANCE_PATH}/${pathSegment(guide.slug, "guide")}`, title: guide.title }))
      };
      return [[context, help]];
    })
  );
}

/** One guide as its page draws it. */
export function guideView(guide: Guide): GuideView {
  return { title: guide.title, summary: guide.summary, isProvisional: guide.provisional === true, blocks: guide.blocks.map(blockView) };
}

function blockView(block: GuideBlock): BlockView {
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return { kind: block.kind, text: block.text };
    case "list":
    case "steps":
      return { kind: block.kind, items: [...block.items] };
    case "table":
      return {
        kind: "table",
        table: {
          caption: block.caption,
          captionClasses: "govuk-table__caption--s",
          head: block.head.map((text) => ({ text })),
          rows: block.rows.map((row) => row.map((text) => ({ text })))
        }
      };
    case "callout":
      return { kind: block.variant, text: block.text };
  }
}

export interface GuidanceGroupView {
  id: string;
  heading: string;
  guides: { slug: string; title: string; summary: string; isProvisional: boolean }[];
}

export interface GuidanceHelp {
  label: string;
  newTabText: string;
  /** The page drawing the link, already accepted by `returnPath`; absent when it is not a place to return to. */
  returnTo?: string;
  guides: { href: string; title: string }[];
}

export type GuidanceHelpView = Partial<Record<GuideContext, GuidanceHelp>>;

export interface GuideView {
  title: string;
  summary: string;
  isProvisional: boolean;
  blocks: BlockView[];
}

/** `govukTable`'s own parameters, with text cells only. */
interface TableParams {
  caption?: string;
  captionClasses: string;
  head: { text: string }[];
  rows: { text: string }[][];
}

type BlockView =
  | { kind: "heading" | "paragraph" | "inset" | "warning"; text: string }
  | { kind: "list" | "steps"; items: string[] }
  | { kind: "table"; table: TableParams };
