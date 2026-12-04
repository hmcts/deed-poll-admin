/**
 * The Master's direction a caseworker must see before enrolling a case or sending it to the Gazette, or null when
 * there is none (plan `docs/plans/20261201-referral-direction-warning.md`).
 *
 * **Why it exists.** api records a direction and changes nothing else on the case: no email, no Gazette change. The
 * ready list reads only the case's own `publishToLondonGazette`, so "publish the last name only" lived on the
 * referral page alone. This carries it to the Enrolment tab and the Gazette batch review. It informs; it gates
 * nothing, and it never sets or clears `publishToLondonGazette`.
 *
 * **Which direction.** A live referral in `Decided` or `Closed` holds one: the direction stands until the office closes
 * the referral, and api closes only a `Decided` one, so a closed referral's direction still applies. `Withdrawn` is
 * withdrawn before any direction, and a direction the Master withdrew leaves the referral `Claimed` with the direction
 * columns cleared, so both fall out by state. The latest by `decisionDate` is shown, and the rest are only counted.
 * With no live direction, a migrated case's previous-system record is used, but only its decision and directions
 * fields: `publishToLondonGazette` is on every case and is no evidence of a referral (`legacy-referral-view.ts`).
 *
 * **`changesToStandardPublication` stays a boolean.** Null is an unanswered question (an older direction) and must
 * never read as "No changes"; the previous system asked no such question, so its answer is always null.
 */
import type { Referral, ReferralState } from "@hmcts/deed-poll-api-client";
import { formatTimestamp, NOT_RECORDED } from "../deed-poll/case-header.js";
import { formatValue } from "../deed-poll/detail-view.js";
import { MASTER_DECISION_LABEL } from "../deed-poll/enums/dynamics-values.js";
import { type FieldDef, LEGACY_REFERRAL_TAB } from "../deed-poll/form-fields.js";

const DIRECTED_STATES: ReadonlySet<ReferralState> = new Set(["Decided", "Closed"]);

const LEGACY_FIELDS: readonly FieldDef[] = LEGACY_REFERRAL_TAB.sections.flatMap((section) => section.fields);
const MASTER_DECISION_FIELD = legacyField("masterDecision");
const MASTER_DATE_OF_DECISION_FIELD = legacyField("masterDateOfDecision");

/**
 * The direction to show for this case, or null when it has none.
 *
 * `record` is the case as a property bag, as `buildLegacyReferralView` takes it, because the previous-system fields
 * are named by the field defs.
 */
export function buildDirectionNotice(referrals: readonly Referral[], record: Record<string, unknown>): DirectionNotice | null {
  // "In full" is false for a customised case: the caseworker has already narrowed what is published, and the review's
  // withheld-details panel says what, so the warning must not claim the opposite.
  const stillSetToPublish = record.publishToLondonGazette === true && record.gazettePublication !== "Customise";
  const directed = referrals.filter((referral) => isDirected(referral.state)).toSorted(byDecisionDateDescending);
  const [latest, ...others] = directed;

  if (latest) {
    return {
      source: "live",
      referralId: latest.id,
      decision: latest.decision ? MASTER_DECISION_LABEL[latest.decision] : NOT_RECORDED,
      directionsText: textOrNull(latest.directionsText),
      decidedBy: textOrNull(latest.decidedBy) ?? NOT_RECORDED,
      decidedOn: formatTimestamp(latest.decisionDate),
      changesToStandardPublication: latest.changesToStandardPublication ?? null,
      stillSetToPublish,
      otherDirections: others.length
    };
  }

  return previousSystemNotice(record, stillSetToPublish);
}

function isDirected(state: ReferralState | null | undefined): boolean {
  return state !== null && state !== undefined && DIRECTED_STATES.has(state);
}

/**
 * Newest first; a direction with no date sorts last, since nothing says it is the latest. A tie goes to the greater
 * id, compared as lowercase text (Postgres's unsigned uuid order), because api's `publicationChangesDirected` (api#291,
 * `PublicationDirection`) breaks it that way and the Gazette tag must name the same referral as this notice.
 */
function byDecisionDateDescending(a: Referral, b: Referral): number {
  const [at, bt] = [timeOf(a.decisionDate), timeOf(b.decisionDate)];
  if (at !== bt) return at < bt ? 1 : -1;
  const [aId, bId] = [String(a.id ?? "").toLowerCase(), String(b.id ?? "").toLowerCase()];

  return aId === bId ? 0 : aId < bId ? 1 : -1;
}

function timeOf(raw: Date | string | null | undefined): number {
  if (raw === null || raw === undefined) return Number.NEGATIVE_INFINITY;
  const time = new Date(raw).getTime();

  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function textOrNull(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
}

/**
 * The previous system's decision and directions, or null when it recorded neither. A record holding only, say, a
 * referral date is history for the Referrals tab, not a direction to act on.
 */
function previousSystemNotice(record: Record<string, unknown>, stillSetToPublish: boolean): DirectionNotice | null {
  const directionsText = textOrNull(record.masterDirections);
  const hasDecision = textOrNull(record.masterDecision) !== null;
  if (!hasDecision && directionsText === null) return null;

  return {
    source: "previousSystem",
    referralId: null,
    decision: hasDecision ? formatValue(MASTER_DECISION_FIELD, record.masterDecision) : NOT_RECORDED,
    directionsText,
    decidedBy: textOrNull(record.masterName) ?? NOT_RECORDED,
    decidedOn: record.masterDateOfDecision ? formatValue(MASTER_DATE_OF_DECISION_FIELD, record.masterDateOfDecision) : NOT_RECORDED,
    changesToStandardPublication: null,
    stillSetToPublish,
    otherDirections: 0
  };
}

/** Throws at module load, not at render, if a field this notice names leaves the previous-system tab. */
function legacyField(name: string): FieldDef {
  const field = LEGACY_FIELDS.find((candidate) => candidate.name === name);
  if (!field) throw new Error(`direction notice: no previous-system field ${name}`);

  return field;
}

/** The direction as the Enrolment tab and the Gazette batch review render it. The words are the pages'. */
export type DirectionNotice = DirectionNoticeSource & DirectionNoticeFields;

/**
 * A live referral's direction, with the referral to link to, or the previous system's record on a migrated case,
 * whose record is on the case's Referrals tab.
 */
type DirectionNoticeSource = { source: "live"; referralId: string } | { source: "previousSystem"; referralId: null };

interface DirectionNoticeFields {
  /** The decision in the referral page's words (`MASTER_DECISION_LABEL`), or "Not recorded". */
  decision: string;
  /** The Master's directions, or null when they gave none. The page chooses the placeholder. */
  directionsText: string | null;
  decidedBy: string;
  decidedOn: string;
  /** True, false, or null when unanswered. Never coerce null to false. */
  changesToStandardPublication: boolean | null;
  /** The case is still `publishToLondonGazette: true`, which the publication warning then also says. */
  stillSetToPublish: boolean;
  /** How many older directions there are besides this one, for a link to the Referrals tab. */
  otherDirections: number;
}
