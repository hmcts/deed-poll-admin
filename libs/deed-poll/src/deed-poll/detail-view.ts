import { type CardBlock, type CardColumn, splitIntoBlocks } from "./card-layout.js";
import type { FieldRules } from "./deed-poll-validation.js";
import { LABELS } from "./enums/dynamics-values.js";
import { type FieldDef, FORM_TABS, type SectionDef, type TabDef } from "./form-fields.js";
import type { FormPresentation } from "./form-presentation.js";

/**
 * Read-only detail view model, built from the SAME FORM_TABS metadata that drives
 * the edit forms. This is the point of the module: the detail page used to hand-list
 * six tabs while the form had nine, so address, minor and declaration fields were
 * editable but never readable back. Deriving both from one source makes that class
 * of drift impossible — a field added to form-fields.ts appears on both pages.
 *
 * Two filters are applied, mirroring what the edit form does:
 *   - per-type field rules (getFieldRules) hide fields the Type does not use,
 *     e.g. minor fields on an adult case;
 *   - FormPresentation.tabs hides the two conditional tabs (Enrolment, Return).
 * A section whose every field is hidden or empty is dropped rather than rendered
 * as a block of "Not provided" rows.
 *
 * The retired "Referral to Master" tab was the third conditional one and is now
 * absent by construction: it is in `CASE_FIELD_TABS` but not `FORM_TABS`, so no
 * rule here can bring it back. Its populated values are a read-only snapshot on
 * the Referrals panel — `../referrals/legacy-referral-view.ts`.
 */

/** Placeholder for an absent value, matching the prototype's house style. */
export const NOT_PROVIDED = "Not provided";

export interface DetailRow {
  key: string;
  value: string;
  /** Card column this row belongs in (see card-layout.ts). */
  column?: CardColumn;
}

export interface DetailSection {
  label: string;
  rows: DetailRow[];
  /**
   * The section's rows as an ordered sequence of card bands (two-column, or full
   * width). A view OF `rows`, not a second source of truth — every row must appear
   * in exactly one band or it would be invisible on the page.
   */
  blocks: CardBlock<DetailRow>[];
}

export interface DetailTab {
  id: string;
  label: string;
  /** Set for child-entity tabs, which render a list rather than rows. */
  subgrid?: NonNullable<TabDef["subgrid"]>;
  sections: DetailSection[];
  /** True when the tab has nothing to show (drives the "None recorded" message). */
  empty: boolean;
}

/** Format one stored value for display, by field kind. */
export function formatValue(field: FieldDef, raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return NOT_PROVIDED;

  switch (field.kind) {
    case "date":
      return formatDate(raw);

    case "boolean":
      return raw ? "Yes" : "No";

    case "enum":
    case "choice":
      return formatOption(field, raw);

    case "multiselect": {
      const values = Array.isArray(raw) ? raw : [raw];
      if (values.length === 0) return NOT_PROVIDED;
      return values.map((value) => formatOption(field, value)).join(", ");
    }

    default:
      return scalarText(raw) ?? NOT_PROVIDED;
  }
}

/** Preserve meaningful zero/false values without invoking object conversion hooks. */
function scalarText(raw: unknown): string | undefined {
  return typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean" ? String(raw) : undefined;
}

function formatOption(field: FieldDef, raw: unknown): string {
  const value = scalarText(raw);
  if (value === undefined) return NOT_PROVIDED;
  const map = field.enumSet ? (LABELS as Record<string, Record<string, string>>)[field.enumSet] : undefined;
  const mapped = map?.[value];
  return typeof mapped === "string" ? mapped : value;
}

/** GOV.UK-style "1 January 2026", or the placeholder when unparseable. */
function formatDate(raw: unknown): string {
  if (!(raw instanceof Date) && typeof raw !== "string") return NOT_PROVIDED;
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return NOT_PROVIDED;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
}

/** Should this field appear at all, per the type's field rules? */
function visible(field: FieldDef, rules: FieldRules): boolean {
  return rules[field.name]?.visible !== false;
}

/**
 * Build the display rows for one section, dropping only fields the type HIDES.
 *
 * Empty values are kept and render "Not provided". This replaced the original
 * skip-if-empty rule when the page moved to two-column cards: the cards exist to
 * replicate the Dynamics form so staff find a given field in the same place every
 * time, and a row that disappears when blank defeats that — it shifts every field
 * below it. Per-type hidden fields are still dropped, so an adult case shows no
 * minor fields; that is a statement about the case type, not about this record.
 */
function buildSection(section: SectionDef, record: Record<string, unknown>, rules: FieldRules): DetailSection | null {
  const rows: DetailRow[] = [];
  for (const field of section.fields) {
    if (!visible(field, rules)) continue;
    if (field.revealedBy && record[field.revealedBy.field] !== field.revealedBy.value) continue;
    rows.push({
      key: field.label,
      value: formatValue(field, record[field.name]),
      column: field.column
    });
  }
  if (rows.length === 0) return null;
  return { label: section.label, rows, blocks: splitIntoBlocks(rows) };
}

/** Which conditional tabs are visible, keyed by tab id. */
function tabVisible(tab: TabDef, presentation: FormPresentation): boolean {
  switch (tab.id) {
    case "enrolment":
      return presentation.tabs.enrolment;
    case "return":
      return presentation.tabs.return;
    default:
      return true;
  }
}

/**
 * Count of child rows backing a subgrid tab, for its empty state.
 *
 * Read off `record` under the subgrid's own name, which for three of the five is the property api nested in
 * the case. `referrals` and `emails` are not on that payload, so the page merges each extra call's result in
 * under the same name, and a caller that forgets to leaves `empty` claiming a referred or written-to case has
 * nothing.
 *
 * Note that `detail.njk` renders each subgrid panel's own "None recorded" from that panel's view model
 * (`referrals.count`, `emails.count`, `notes.count`, `case.witnesses.length`, `documents.length`) rather than from `empty`,
 * which the template reads for field tabs only. So `empty` is a property of this model that has to be true,
 * not the switch the message hangs off — do not rely on it to hide a populated list.
 *
 * That is also why `referrals` or `emails` being `null` — the read failed, see `src/pages/deed-polls/[id].ts` — is left
 * counting as 0 rather than given a third `empty: unknown` state: `[]` would say the same thing, and no
 * template reads it for a subgrid. The panel's own `unavailable` is what a caseworker sees. If `empty` ever
 * does drive subgrid copy, this is the line that has to change first.
 */
function subgridCount(subgrid: NonNullable<TabDef["subgrid"]>, record: Record<string, unknown>): number {
  const list = record[subgrid];
  return Array.isArray(list) ? list.length : 0;
}

/**
 * Build the full detail view model: every FORM_TABS tab the record's type and
 * state allow, each with its populated rows. Subgrid tabs carry no sections —
 * the template renders their child records directly off `case`.
 */
export function buildDetailTabs(record: Record<string, unknown>, rules: FieldRules, presentation: FormPresentation): DetailTab[] {
  const tabs: DetailTab[] = [];

  for (const tab of FORM_TABS) {
    if (!tabVisible(tab, presentation)) continue;

    if (tab.subgrid) {
      tabs.push({
        id: tab.id,
        label: tab.label,
        subgrid: tab.subgrid,
        sections: [],
        empty: subgridCount(tab.subgrid, record) === 0
      });
      continue;
    }

    const sections = tab.sections.map((s) => buildSection(s, record, rules)).filter((s): s is DetailSection => s !== null);

    tabs.push({
      id: tab.id,
      label: tab.label,
      sections,
      empty: sections.length === 0
    });
  }

  return tabs;
}
