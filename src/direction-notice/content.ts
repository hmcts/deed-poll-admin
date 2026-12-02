/**
 * The direction notice's words, shared by the Enrolment edit tab and the Gazette batch review because both render
 * one partial (`deed-polls/direction-notice.njk`). The labels are the referral page's own
 * (`[id]/referrals/[referralId].ts`), so a caseworker reads the same direction in the same words on every page.
 */

export const en = {
  heading: "Direction from the Master",
  previousSystemHeading: "Direction from the Master (previous system)",
  decisionLabel: "Decision",
  directionsLabel: "Directions",
  gazetteLabel: "Changes to the standard publications in the Gazette",
  decidedByLabel: "Decided by",
  decidedLabel: "Decision date",
  yes: "Yes",
  no: "No",
  // api's `changesToStandardPublication` is nullish: an unanswered question must never read as "No".
  gazetteNotRecorded: "Not recorded",
  viewReferral: "View the referral",
  viewPreviousSystemReferral: "View the previous system's referral information",
  otherDirections: (count: number) =>
    count === 1 ? "There is 1 other direction from the Master on this case." : `There are ${count} other directions from the Master on this case.`,
  viewAllReferrals: "View all referrals",
  warningIconFallback: "Warning",
  changesWarning: "The Master directed changes to the standard publication in the London Gazette.",
  stillSetToPublish:
    "This application is still set to be published in full in the London Gazette. Check the Master's direction before enrolling or sending it.",
  // A failed referrals read is said, never hidden: the point of the notice is that nobody misses a direction.
  unavailable: "Referral directions could not be loaded. Check the referrals on this case before enrolling or sending it.",
  viewReferrals: "View the referrals on this case"
};

export const cy = { ...en };
