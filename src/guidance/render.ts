/**
 * What the Guidance pages draw (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 3, 8 and 11).
 *
 * **English only, on purpose** (Steve, 2026-12-07): staff guidance is not translated, so the chrome text sits in
 * `COPY` rather than in `en`/`cy` pairs, and neither this directory nor `src/pages/guidance` is on the Welsh
 * extractor's `INCLUDE`. Every value here is text: the templates escape it like any other `{{ }}`, and the GOV.UK
 * macros are only ever given `text`, never `html`.
 */
import type { Guide, GuideBlock } from "./guide.js";

/** Removed after AAT sign-off (plan Task 8). */
export const GUIDANCE_UNDER_REVIEW = "This guidance is being tested with caseworkers. Tell your Team leader if something does not match what you do.";

export const GUIDANCE_PATH = "/guidance";

export const COPY = {
  listTitle: "Guidance",
  listIntro: "How to do the tasks in this service. You see the guidance for the work your role does.",
  noGuides: "There is no guidance for your role yet.",
  allGuidance: "All guidance",
  provisional: "Provisional: not yet approved by the business",
  underReviewTitle: "Important",
  underReview: GUIDANCE_UNDER_REVIEW,
  navigation: "Guidance"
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
