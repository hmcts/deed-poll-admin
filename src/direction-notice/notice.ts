/**
 * The Master's direction as the Enrolment tab and the Gazette batch review draw it (plan
 * `docs/plans/20261201-referral-direction-warning.md`). The rule of which direction to show is the domain's
 * (`buildDirectionNotice`); this reads the case's referrals and puts the rule's answer into this app's words and
 * paths.
 *
 * **The referrals read is never fatal.** The case is what either page is for, and `GET /caseworker/cases/{id}`
 * carries no referrals, so this is a call of its own that degrades to a sentence saying the directions could not be
 * loaded, never to silence: a page that drew nothing would read as "no direction", which is the one thing the notice
 * exists to rule out.
 */
import { buildDirectionNotice, type Caller, type DirectionNotice, findReferrals, NOT_PROVIDED } from "@hmcts/deed-poll";
import { casePath } from "../case-path.js";
import { forLog } from "../for-log.js";
import { pathSegment } from "../path-segment.js";
import { cy, en } from "./content.js";

/**
 * The notice for one case, or null when it has no direction to show.
 *
 * Takes the page's own case read rather than the case, so the referrals read runs alongside it instead of after it,
 * and the previous system's fields cost no second read. A failed case read rejects this as it rejects the page; the
 * referrals failure is logged only once the case is known to exist, because a mistyped id 404s both reads (the
 * `[id].ts` rule).
 */
export async function loadDirectionNotice(
  caseId: string,
  caseRead: Promise<object>,
  caller: Caller,
  locale: string | undefined
): Promise<DirectionNoticeModel | null> {
  const content = locale === "cy" ? cy : en;
  const referralsRead = findReferrals(caseId, caller).then(
    (referrals) => ({ ok: true as const, referrals }),
    (error: unknown) => ({ ok: false as const, error })
  );

  // A property bag, as `buildDirectionNotice` takes it: the previous system's fields are named by the field defs.
  const record = (await caseRead) as Record<string, unknown>;
  // Built only once the case read has settled: `casePath` refuses an unusable id (`..`) by throwing, and throwing
  // before the case read is awaited would leave that read's own rejection unobserved, an unhandled rejection.
  const referralsHref = `${casePath(caseId)}#referrals`;
  const result = await referralsRead;
  if (!result.ok) {
    console.error(`direction notice: referrals unavailable: ${forLog(result.error instanceof Error ? result.error.message : String(result.error))}`);

    return { state: "unavailable", text: content.unavailable, link: { href: referralsHref, text: content.viewReferrals } };
  }

  const notice = buildDirectionNotice(result.referrals, record);

  return notice ? shownModel(notice, caseId, referralsHref, content) : null;
}

function shownModel(notice: DirectionNotice, caseId: string, referralsHref: string, content: typeof en): DirectionNoticeModel {
  const isLive = notice.source === "live";
  const rows = [
    { key: { text: content.decisionLabel }, value: { text: notice.decision } },
    { key: { text: content.directionsLabel }, value: { text: notice.directionsText ?? NOT_PROVIDED } },
    // The previous system never asked the publication question, so it has no row rather than a "Not recorded" one.
    ...(isLive ? [{ key: { text: content.gazetteLabel }, value: { text: gazetteAnswer(notice.changesToStandardPublication, content) } }] : []),
    { key: { text: content.decidedByLabel }, value: { text: notice.decidedBy } },
    { key: { text: content.decidedLabel }, value: { text: notice.decidedOn } }
  ];
  const directsChanges = notice.changesToStandardPublication === true;

  return {
    state: "shown",
    heading: isLive ? content.heading : content.previousSystemHeading,
    rows,
    link:
      notice.source === "live"
        ? { href: `${casePath(caseId)}/referrals/${pathSegment(notice.referralId, "referral id")}`, text: content.viewReferral }
        : { href: referralsHref, text: content.viewPreviousSystemReferral },
    others:
      notice.otherDirections > 0 ? { text: content.otherDirections(notice.otherDirections), href: referralsHref, linkText: content.viewAllReferrals } : null,
    warning: directsChanges
      ? {
          iconFallbackText: content.warningIconFallback,
          text: content.changesWarning,
          directionsText: notice.directionsText,
          stillSetToPublish: notice.stillSetToPublish ? content.stillSetToPublish : null
        }
      : null
  };
}

/** Three answers, because api's `changesToStandardPublication` is nullish — the referral page's rule. */
function gazetteAnswer(changesToStandardPublication: boolean | null, content: typeof en): string {
  if (changesToStandardPublication === true) return content.yes;
  if (changesToStandardPublication === false) return content.no;

  return content.gazetteNotRecorded;
}

export type DirectionNoticeModel =
  | {
      state: "shown";
      heading: string;
      rows: { key: { text: string }; value: { text: string } }[];
      link: { href: string; text: string };
      others: { text: string; href: string; linkText: string } | null;
      warning: { iconFallbackText: string; text: string; directionsText: string | null; stillSetToPublish: string | null } | null;
    }
  | { state: "unavailable"; text: string; link: { href: string; text: string } };
