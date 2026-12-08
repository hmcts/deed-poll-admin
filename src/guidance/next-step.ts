/**
 * The case page's "What next?" panel (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 5): the one
 * guide for where the case is now, chosen from its state, its live referral and api's `awaitingConfirmationSince`.
 *
 * **The referral comes before the state.** Raising a referral writes no date, so a case with a referral reads the
 * same state as before it was raised; only the referral says it is with a Master or back with a direction. And a
 * case waiting for the applicant's answer still reads `Returned` (there is no ninth state), so that date comes first
 * of all, or the panel would send a caseworker to the returns guide for a case that has not been returned.
 *
 * The panel informs and gates nothing, and a guide the user may not read is no panel, so it cannot disclose one.
 */
import { type CurrentUser, DeedPollState, type findReferrals, TERMINAL_REFERRAL_STATES } from "@hmcts/deed-poll";
import { pathSegment } from "../path-segment.js";
import { guideFor } from "./registry.js";
import { GUIDANCE_PATH } from "./render.js";
import { withReturn } from "./return-path.js";

/** Also the applicant-response guide: its second half is recording the applicant's answer. */
const DIRECTION_GUIDE = "when-the-master-has-given-a-direction";
const REFERRAL_GUIDE = "raising-a-referral";

/**
 * A `Record`, so a ninth state cannot arrive without a decision here. `ReadyForMaster` and `ReferredToMaster` are
 * reached only by a migrated case's retired dates (the live referral flow writes neither): the first still needs
 * referring, and the second was referred in the previous system, whose direction is what is acted on next.
 * `Enroled` has no next step for a caseworker, so it draws no panel.
 */
const STATE_GUIDE: Record<DeedPollState, string | null> = {
  [DeedPollState.Received]: "checking-a-new-application",
  [DeedPollState.AwaitingFurtherDocs]: "asking-for-missing-documents",
  [DeedPollState.ReadyForMaster]: REFERRAL_GUIDE,
  [DeedPollState.ReferredToMaster]: DIRECTION_GUIDE,
  [DeedPollState.AwaitingSignature]: "asking-the-applicant-to-sign",
  [DeedPollState.AwaitingEnrolment]: "enrolling-an-application",
  [DeedPollState.Enroled]: null,
  [DeedPollState.Returned]: "returning-an-application"
};

/** The slug of the guide for the case's next step, or null when there is none. Pure: no access is checked here. */
export function nextStepSlug({ state, referrals, awaitingConfirmationSince }: NextStepInput): string | null {
  if (awaitingConfirmationSince !== null && awaitingConfirmationSince !== undefined) return DIRECTION_GUIDE;

  // An unpublished referral state counts as live, as `isLive` in `referrals-view.ts` has it, and with nothing known
  // about it the referral guide (follow it, withdraw it) is the one that is true of every live state.
  const live = referrals?.find((referral) => !(referral.state && TERMINAL_REFERRAL_STATES.includes(referral.state)));
  if (live !== undefined) return live.state === "Decided" ? DIRECTION_GUIDE : REFERRAL_GUIDE;

  return state ? STATE_GUIDE[state] : null;
}

/**
 * The panel for this user, or null when no guide applies or they may not read it. `returnTo` is the case page, which
 * the guide's back link returns to.
 */
export function nextStepView(user: CurrentUser, input: NextStepInput, returnTo?: string): NextStepView | null {
  const slug = nextStepSlug(input);
  const guide = slug === null ? undefined : guideFor(user, slug);
  if (guide === undefined) return null;

  return {
    heading: "What next?",
    title: guide.title,
    summary: guide.summary,
    href: withReturn(`${GUIDANCE_PATH}/${pathSegment(guide.slug, "guide")}`, returnTo)
  };
}

type Referral = Awaited<ReturnType<typeof findReferrals>>[number];

export interface NextStepInput {
  state: DeedPollState | null | undefined;
  /** The case's referrals, or null when they could not be read, which leaves the state to decide. */
  referrals: readonly Pick<Referral, "state">[] | null;
  awaitingConfirmationSince: Date | string | null | undefined;
}

export interface NextStepView {
  heading: string;
  title: string;
  summary: string;
  href: string;
}
