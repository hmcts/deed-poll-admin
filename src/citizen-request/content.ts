/**
 * The applicant's request to the court, in the words the case page and the raise-a-referral page share, because both
 * draw one partial (`deed-polls/citizen-request.njk`). The reasons' labels are not here: they are the staff wording
 * `REFERRAL_REASON_LABEL` already holds.
 *
 * The referral sentence is in three parts so "refer the case" can be a link where the page offers that action and
 * plain text where it does not.
 */

export const en = {
  heading: "The applicant has asked the court to consider something",
  detailsLabel: "In their words:",
  notReferredBefore: "This does not raise a referral by itself. If it needs a Master, ",
  notReferredLink: "refer the case",
  notReferredAfter: ".",
  evidence: "Any evidence they uploaded is on the Documents tab as 'Evidence for a request to the court'."
};

// Pending translation: `cy` mirrors `en`, so `yarn welsh:check` lists these for the translator.
export const cy = { ...en };
