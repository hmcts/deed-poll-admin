/**
 * The staff guidance content model (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 1).
 *
 * Content is typed English data, changed by pull request (Steve, 2026-12-07): no editor, no database, no raw HTML.
 * Every block is text that a template escapes like any other `{{ }}`, so a guide can never carry markup.
 * `contentProblems` is the check that runs over the shipped content in a unit test, so a malformed guide fails the
 * build rather than a page.
 */
import type { Capability } from "@hmcts/deed-poll";

/** The places that link to a guide. Closed, so a template asking for a context nothing knows about is a type error. */
export const GUIDE_CONTEXTS = [
  "case-application",
  "case-documents",
  "case-emails",
  "case-signature",
  "case-referrals",
  "case-enrolment",
  "case-return-refund",
  "case-notes",
  "referral-raise",
  "referral-detail",
  "referral-queue",
  "gazette",
  "gazette-batch",
  "gazette-requests",
  "settings",
  "my-referrals",
  "judicial-referral",
  "direction"
] as const;

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Text no shipped guide may contain. `[CONFIRM]` marks an open business question in the drafts; `@` and `http` keep
 * email addresses and links out, because the staff-name list the drafts were checked against must not enter the repo.
 */
const FORBIDDEN_TEXT = [
  { pattern: /\[CONFIRM\]/i, reason: "an unresolved [CONFIRM] marker" },
  { pattern: /@/, reason: "an @" },
  { pattern: /http/i, reason: "a link (http)" }
];

/** Every problem with a list of guides, as sentences naming the guide. Empty when the content is sound. */
export function contentProblems(guides: readonly Guide[]): string[] {
  const seen = new Set<string>();
  return guides.flatMap((guide) => {
    const duplicate = seen.has(guide.slug) ? [`${guide.slug}: duplicate slug`] : [];
    seen.add(guide.slug);
    return [...duplicate, ...guideProblems(guide)];
  });
}

function guideProblems(guide: Guide): string[] {
  const slug = SLUG_PATTERN.test(guide.slug) ? [] : [`${guide.slug}: slug is not lower-case words joined by hyphens`];
  const contexts = guide.contexts
    .filter((context) => !(GUIDE_CONTEXTS as readonly string[]).includes(context))
    .map((context) => `${guide.slug}: unknown context ${context}`);
  const tables = guide.blocks.flatMap((block) => (block.kind === "table" ? tableProblems(guide.slug, block) : []));
  const text = [guide.title, guide.summary, ...guide.blocks.flatMap(blockText)].flatMap((value) =>
    FORBIDDEN_TEXT.filter(({ pattern }) => pattern.test(value)).map(({ reason }) => `${guide.slug}: contains ${reason}`)
  );
  return [...slug, ...contexts, ...tables, ...text];
}

function tableProblems(slug: string, table: TableBlock): string[] {
  return table.rows.flatMap((row, index) =>
    row.length === table.head.length ? [] : [`${slug}: table row ${index + 1} has ${row.length} cells, not ${table.head.length}`]
  );
}

function blockText(block: GuideBlock): string[] {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "callout":
      return [block.text];
    case "list":
    case "steps":
      return [...block.items];
    case "table":
      return [...(block.caption === undefined ? [] : [block.caption]), ...block.head, ...block.rows.flat()];
  }
}

export type GuideContext = (typeof GUIDE_CONTEXTS)[number];

/** `aat-only`: depends on a flow not yet released to production (citizen submission, paper-case creation). */
export type Availability = "aat-only";

export interface Guide {
  slug: string;
  title: string;
  summary: string;
  /** Which area of `GET /me` the reader must hold. A user holding both sees both. */
  audience: "staff" | "judicial";
  /** A capability the reader must also hold. One guide, one access rule: split a guide rather than gate a part of it. */
  requires?: Capability;
  contexts: readonly GuideContext[];
  /** Position in the list and among a context's links, lowest first. */
  order: number;
  availability?: Availability;
  /** Contains a rule the business has not yet approved; the pages tag it. */
  provisional?: boolean;
  blocks: readonly GuideBlock[];
}

interface BlockBase {
  availability?: Availability;
}

export interface HeadingBlock extends BlockBase {
  kind: "heading";
  text: string;
}

export interface ParagraphBlock extends BlockBase {
  kind: "paragraph";
  text: string;
}

export interface ListBlock extends BlockBase {
  kind: "list";
  items: readonly string[];
}

export interface StepsBlock extends BlockBase {
  kind: "steps";
  items: readonly string[];
}

export interface TableBlock extends BlockBase {
  kind: "table";
  caption?: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}

export interface CalloutBlock extends BlockBase {
  kind: "callout";
  variant: "inset" | "warning";
  text: string;
}

export type GuideBlock = HeadingBlock | ParagraphBlock | ListBlock | StepsBlock | TableBlock | CalloutBlock;
