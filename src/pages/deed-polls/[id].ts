/**
 * The read-only case detail page, ported from the prototype's `@Get(':id')`.
 *
 * Every part of the view model comes from the domain — `buildDetailTabs`, `buildCaseHeader`,
 * `buildNotesView`, `buildDocumentsView`, `build` for presentation — so this handler assembles
 * rather than decides. That matters more here than anywhere: the tabs, sections and rows are derived
 * from `FORM_TABS`, the same metadata the edit forms use, which is what stops the read-only page
 * falling behind the form the way it once did. A new field belongs in `form-fields.ts` and then
 * appears on both.
 *
 * `findDeedPoll` includes the children, so notes, witnesses and documents come from the one query.
 *
 * Referrals and emails are the exceptions and cost a call each: `GET /caseworker/cases/{id}` carries neither,
 * so those two tabs have to ask — the reason `libs/deed-poll/src/referrals/service.ts` and
 * `libs/deed-poll/src/emails/service.ts` read them dedicated rather than off the case. Each goes to the
 * template twice over: merged into the record handed to `buildDetailTabs`, which counts it under its own name
 * like the other three subgrids, and as the view model the panel actually renders from.
 *
 * **Two of the four calls are fatal, and neither referrals nor emails is one of them.** The distinction is
 * load-bearing versus additive: `findDeedPoll` is the case, and `getCaseFieldRules` decides which fields exist
 * on the page at all, so neither has a page without it. Referrals and emails are one panel each out of
 * several, and the cost of making them fatal was out of proportion to it — `deed-poll-api-client`'s `classify`
 * maps by status, so a referrals 404 became `NotFoundError` and rendered "Page not found" for a case that
 * exists, a 5xx or a timeout became the 500 page, and a 403 rendered the 404 template. Three disguises, none
 * of which mentions the panel, for a failure `client.ts` itself classifies as "try again shortly".
 *
 * So each degrades to its own `unavailable…View()` and is logged, the same trade
 * `deed-polls/index.ts`'s `savedQueryEntries` makes for the saved-query nav. What they must **not** do is
 * degrade silently to an empty tab: "never referred" and "could not find out" are opposite claims, and so are
 * "nothing has been sent to this applicant" and "we could not find out", which is why both view models carry
 * `unavailable` rather than an empty list.
 *
 * **One referral tab, not two.** The retired "Referral to Master" tab is out of `FORM_TABS`, so the Referrals
 * panel is the whole of the case's referral surface: the live history from api, and above it the populated
 * retired fields as a read-only snapshot (`buildLegacyReferralView`). That snapshot comes off the case, so it
 * survives a failed referrals read — the two are different records and one failing says nothing about the other.
 *
 * **The emails read is additive on this page and load-bearing on the journey behind it.** api answers the tab,
 * the compose form and the per-email content out of the one payload (decision 8 of
 * `docs/plans/notify-2-caseworker-email-tab.md`), so a failure here costs the panel its table and its Send
 * button — `unavailableEmailsView()` offers neither, because the compose page reads the same endpoint and
 * would not load either.
 *
 * **The emails panel has no equivalent of the legacy snapshot**, and the asymmetry is api's rather than an
 * omission: there were no emails in the previous system to keep, so a failed emails read leaves the panel with
 * nothing at all to show, where a failed referrals read still has the retired fields.
 */
import {
  awaitingConfirmationRequestedOn,
  buildCaseHeader,
  buildDetailTabs,
  buildDocumentsView,
  buildEmailsView,
  buildLegacyReferralView,
  buildNotesView,
  build as buildPresentation,
  buildReferralsView,
  can,
  DELETE_APPLICATION,
  DOCUMENT_COLUMNS,
  findCaseEmails,
  findDeedPoll,
  findReferrals,
  getCaseFieldRules,
  NotFoundError,
  unavailableEmailsView,
  unavailableReferralsView,
  witnessCountText
} from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { deletionConfirmationPath } from "../../application-deletion/paths.js";
import { callerFromRequest, userFromRequest } from "../../auth/current-user.js";
import { casePath } from "../../case-path.js";
import { citizenRequestPanel } from "../../citizen-request/panel.js";
import { documentDeletionConfirmationPath } from "../../document-deletion/paths.js";
import { caseViewerScope, documentPaths } from "../../document-viewer/context.js";
import { forLog } from "../../for-log.js";
import { nextStepView } from "../../guidance/next-step.js";
import { currentPath } from "../../guidance/return-path.js";
import { pathSegment } from "../../path-segment.js";

const en = {
  title: "Case",
  privateTag: "Private",
  declarantTag: "Declarant",
  bannerTitle: "Important",
  // Beside the case state and never instead of it — `notify-3b` decision 2. There is no ninth case state, so
  // `Returned` is still what the header's State row reads and this sentence is the only thing that says the case
  // is waiting. It states the fact and the date and stops: what a confirmed case is then ready for, and which
  // date a caseworker should set next, is the open business question of `notify-3b` flag 1, so no wording here
  // may imply one (decision 8). "was asked on" rather than "since" because the date is when the email was sent,
  // and it is the EARLIEST outstanding request where a case holds two — see `awaitingConfirmationRequestedOn`.
  awaitingConfirmationFor: (requestedOn: string) =>
    `The applicant was asked on ${requestedOn} whether they want to proceed, and has not replied yet. Their reply is recorded against the referral it was requested for — see the Referrals tab.`,
  noneRecorded: "None recorded.",
  notEdited: "Not edited",
  addNote: "Add a note",
  addWitness: "Add a witness",
  uploadDocument: "Upload a document",
  changeLink: "Change",
  backToCases: "Back to cases",
  unknownType: "Unknown",
  noteColumns: ["NoteID", "Note", "Created", "Modified"],
  amendNoteHint: "amend this note",
  // Decision 3: "Referral status" and not "Status". This table sits on a case whose own header carries a
  // `DeedPollState`, and a referral decision does not determine that — so the column says which status it is.
  referralColumns: ["Raised", "Referral status", "Reasons", "Urgency"],
  // Which row the inset notice above is about. Without it the notice sends a caseworker to a tab that lists
  // dates, statuses and reasons and says nothing about a confirmation, so a case with more than one referral in
  // its history has to be opened row by row to find the one that was asked.
  //
  // Beside the status rather than instead of it, and not a tag: a referral's state and its confirmation are two
  // different facts about the same row — `Closed` clears neither confirmation column, so "Direction actioned"
  // and "waiting for the applicant" are a pair that can both be true. It says nothing about what to do next,
  // for the reason the notice says nothing (decision 8).
  referralAwaitingConfirmation: "Awaiting the applicant's response",
  // The row's own notice that the judge changed or withdrew their direction, from api's `directionChangedAt`. The
  // same sentence as the referral page's, which is where the case note api wrote is one click nearer.
  directionChangedFor: (changedOn: string) => `The Master changed this direction on ${changedOn}.`,
  raiseReferral: "Refer this case to a Master",
  viewReferralHint: "view this referral",
  // Decision 9: the previous system recorded no reasons, so a migrated referral has none and says which it is.
  migratedReferral: "Migrated from the previous system",
  // Shown instead of the raise button while a referral is live: a case holds one at a time, and api answers
  // 409 for the second. Saying so beats a button that only fails.
  //
  // **Keyed by the live referral's state, because one sentence cannot cover three.** The single message this
  // replaced told every caseworker to withdraw the open referral — including the one looking at a direction
  // the judiciary had already returned, which is exactly the work they were being asked to do and a thing api
  // refuses to withdraw (`referrals-admin-4` decision 5). `stateUnknown` is not the failed-read message:
  // `referralsUnavailable` says nothing was read, while this says a referral was read and could not be
  // understood.
  liveReferralMessages: {
    // Plan Fa1: an `Open` referral waits for a Team leader or Delivery Manager to send it to a Master.
    waitingForAssignment: "This case has a referral waiting to be sent to a Master. Withdraw it before raising another.",
    withJudiciary: "This case is with a Master. Withdraw the open referral before raising another.",
    directionReceived:
      "A Master has returned a direction on this case. Carry out the direction, make any case updates it requires, and mark the referral as actioned before raising another.",
    stateUnknown: "This case has a referral whose status could not be read, so no further referral can be raised yet. Try again shortly."
  },
  // The retired "Refer to Master" record, above the live history on the same panel. Its own heading and a
  // sentence saying where the values came from, because without one a caseworker reads ten fields with judicial
  // wording as something this service is still keeping up to date — and the point of the snapshot is that
  // nothing writes to it any more (`referrals-admin-4` decision 2).
  legacyReferralHeading: "Previous system referral information",
  legacyReferralIntro:
    "This referral record was recorded in the previous system. It is kept for reference, is not updated, and is separate from the referrals listed above.",
  // The referrals read failed. Worded so it cannot be read as "this case has no referrals" — the whole point
  // of the degraded state is that the panel is not making a claim about the case. See the docblock.
  referralsUnavailable:
    "Referral information could not be loaded, so this tab cannot say whether the case is with a Master. The rest of the case is shown as normal. Try again shortly.",
  // GOV.UK's own fallback for the warning icon, which is decorative and needs a text equivalent.
  warningIcon: "Warning",
  emailColumns: ["Email", "Created", "Status"],
  // "Created" and not "Sent" for the timestamp column, because a `Pending` row has a timestamp and has not
  // gone: api's field is the outbox row's `createdOn`, and a column headed "Sent" beside a state of "Waiting
  // to send" would contradict itself.
  viewEmailHint: "view what was sent",
  // Carries the template name, so a second sendable template arriving from notify-3 needs no new label — and
  // so the button still says what it does when read out of context by a screen reader.
  sendEmail: "Send an email",
  // Decision 10. The state column's words are the domain's (`NOTIFY_STATE_LABEL`), and this is the sentence
  // that makes "Accepted by Notify" unmistakable: there are no delivery callbacks in this estate, so the
  // service cannot know the applicant received or read anything, and a caseworker who assumed otherwise on a
  // bounced email is the failure the tab exists to prevent.
  emailsStateHint:
    "“Accepted by Notify” means GOV.UK Notify took the email to send. It is not confirmation that the applicant received or read it. Ring the applicant about anything that failed.",
  // The banner a completed send comes back to. "Accepted by GOV.UK Notify" rather than "sent to the applicant"
  // for the reason the state column is worded that way: api knows Notify took the email and nothing more.
  successTitle: "Success",
  emailSent: "The email has been accepted by GOV.UK Notify for sending to the applicant.",
  // api's insert is `ON CONFLICT DO NOTHING` on one email per referral, so a double-click or a browser resubmit
  // writes nothing and answers with the first row. Told as a success, because reporting a failure would invite a
  // third attempt — `emails/[template]/send.ts` has the reasoning.
  emailAlreadySent: "This email had already been sent for this case, so it was not sent again.",
  viewSentEmail: "View the email",
  // Where a restore lands (`deletions/[requestId]/restore.ts`). The query string is user input, but the sentence is
  // true of any case this page can render: a deleted application is not found, so one shown here is on the service.
  applicationRestored: "The application has been restored and is back on the service.",
  // Where a completed document deletion lands (`documents/[documentId]/delete.ts`). User input like the restore's, so
  // it names no document: the sentence is only ever reached by api answering `Completed`, or by someone typing it.
  documentDeleted: "Document deleted. The reason has been recorded in the audit trail and as a case note.",
  deleteApplication: "Delete application",
  // The emails read failed. Worded, like the referrals one, so it cannot be read as "nothing has been sent".
  emailsUnavailable:
    "Email information could not be loaded, so this tab cannot say what has been sent to the applicant, and no email can be sent from here at the moment. The rest of the case is shown as normal. Try again shortly.",
  documentColumns: DOCUMENT_COLUMNS,
  documentActionsColumn: "Actions",
  deleteDocument: "Delete",
  amendWitnessHint: "amend this witness",
  witnessAddress: "Address",
  witnessOccupation: "Occupation",
  witnessDeclarant: "Declarant",
  // A witness name is nullable on the wire and the schema sets no minimum, so it can be absent — and the
  // name is the link into the amend page, which an empty anchor would leave nothing to click.
  unnamedWitness: "Unnamed witness",
  yes: "Yes",
  no: "No"
};

// English content in the cy shape — see the note in index.ts.
const cy = { ...en };

export const GET = async (req: Request, res: Response) => {
  const caller = callerFromRequest(req);
  // The rules hang off the case alone, so they start the moment it resolves rather than once the two panels'
  // reads have settled too. A failed case read rejects this chain without asking for rules. The rules depend on
  // the type, the migrated flag and the Gazette choice, and api answers that question rather than being asked
  // for a case — hence a second call rather than a value carried on the case.
  const caseRead = findDeedPoll(req.params.id, caller);
  const rulesRead = caseRead.then((found) =>
    getCaseFieldRules({ type: found.type, migrated: found.migratedRecord === true, publishToGazette: found.publishToLondonGazette !== false }, caller)
  );
  // `allSettled` rather than `all` so the failures can be told apart — under `all` any one of them rejects the
  // handler, and only the case and its rules are the page. It also observes every promise started above.
  const [caseResult, rulesResult, referralsRead, emailsRead] = await Promise.allSettled([
    caseRead,
    rulesRead,
    findReferrals(req.params.id, caller),
    findCaseEmails(req.params.id, caller)
  ]);

  // The case is what the page is for, so its failure is still the page's: `NotFoundError` reaches the 404
  // page through `src/errors.ts` exactly as it did before.
  if (caseResult.status === "rejected") throw caseResult.reason;
  const found = caseResult.value;

  // Logged only now the case is known to exist. A mistyped id 404s *both* calls — `findReferrals` answers
  // api's 404 rather than an empty list — so logging any earlier would file a referrals fault for every
  // wrong URL and bury the real ones. No caller and no case id, per `client.ts`'s no-PII rule: what a search
  // of the logs needs to answer is whether the panel is degrading, not whose case it was.
  if (referralsRead.status === "rejected") {
    console.error(`referrals unavailable: ${forLog(referralsRead.reason instanceof Error ? referralsRead.reason.message : String(referralsRead.reason))}`);
  }
  // Same rule and the same reasons — and one of its own: api answers this read 400 for a case whose refusal
  // carries no directions text (flag 7 of the plan), so the message is worth having in the logs to tell that
  // apart from an outage.
  if (emailsRead.status === "rejected") {
    console.error(`emails unavailable: ${forLog(emailsRead.reason instanceof Error ? emailsRead.reason.message : String(emailsRead.reason))}`);
  }
  // Fatal like the case, but only after the panels are logged: the case exists, so their failures are real ones,
  // and in an api outage they are what tells a rules-endpoint fault from everything failing at once.
  if (rulesResult.status === "rejected") throw rulesResult.reason;
  const rules = rulesResult.value;

  const referrals = referralsRead.status === "fulfilled" ? referralsRead.value : null;
  const emails = emailsRead.status === "fulfilled" ? emailsRead.value : null;
  const user = userFromRequest(req);
  const { isAdmin } = user;

  // No `referToMasterChoice`: it used to decide whether the retired referral tab was shown, and that tab is
  // gone from `FORM_TABS` — see `form-presentation.ts`. The record's own values now decide whether the
  // read-only snapshot renders, which is the right test for history.
  const presentation = buildPresentation({ type: found.type, privacy: found.privacy, state: found.state }, { isAdmin, isNew: false });

  // Resolved here as well as by the render interceptor, because the waiting sentence interpolates a date the
  // template does not have — the pattern `.claude/rules/frontend.md` gives for an `en` entry that is a function.
  const content = res.locals.locale === "cy" ? cy : en;
  // Off the case, like the legacy referral snapshot: `awaitingConfirmationSince` is api's own denormalisation, so
  // the sentence survives a failed referrals read and is never derived from the referrals or the email history
  // (decision 2). Empty rather than null, so the template asks "is there something to say".
  const requestedOn = awaitingConfirmationRequestedOn(found);
  const referralsView = referrals ? buildReferralsView(referrals) : unavailableReferralsView();

  res.render("deed-polls/detail", {
    // The page title is the reference, so it is passed rather than sitting in `en`: it is data.
    pageHeading: found.displayReference,
    case: found,
    awaitingConfirmation: requestedOn === null ? "" : content.awaitingConfirmationFor(requestedOn),
    // What the applicant asked the court to consider online, off the case like the sentence above. "refer the case"
    // links only where the Referrals panel offers raising one, so the panel never offers what the page withholds.
    citizenRequest: citizenRequestPanel(found, res.locals.locale, referralsView.offerRaise ? `${casePath(found.id)}/referrals/new` : null),
    // The staff guide for where the case is now (`src/guidance/next-step.ts`), null when none applies or this user may
    // not read it. English only, like every guidance string. A failed referrals read leaves the state to decide.
    nextStep: nextStepView(user, { state: found.state, referrals, awaitingConfirmationSince: found.awaitingConfirmationSince }, currentPath(req)),
    presentation,
    // `referrals` and `emails` merged in because they are the two subgrids whose rows are not on the case —
    // see the docblock. A failed read passes `null`, which `subgridCount` counts as 0 and so marks the tab
    // `empty`. That is a claim the template never renders for a subgrid (`detail-view.ts`), and `[]` would say
    // the same thing, so it is left rather than given an `empty: unknown` no page reads. Each panel's own
    // states are what a caseworker sees. `emails` is the history rather than the whole payload, because that
    // is the list the tab's rows come from.
    tabs: buildDetailTabs({ ...found, referrals, emails: emails?.history ?? null } as unknown as Record<string, unknown>, rules, presentation),
    header: buildCaseHeader(found),
    notes: buildNotesView(found.notes),
    // Each row opens the full-page viewer, which offers the original download itself. The path is built here
    // with the viewer's own helpers, so the case page and the viewer cannot disagree on where a document lives.
    documents: buildDocumentsView(found.documents).map((document) => ({
      ...document,
      viewHref: documentPaths(caseViewerScope(found.id), document.id).viewPath,
      // Every staff user, every document type, and no eligibility read per row: api decides whether this document
      // may go, and the confirmation page renders its refusal by code (`documents/[documentId]/delete.ts`).
      deleteHref: documentDeletionConfirmationPath(found.id, document.id)
    })),
    referrals: referralsView,
    // Per row, so keyed by referral id: the sentence interpolates each row's date, and the template looks its row
    // up rather than calling content. A failed read has no rows and so no notices.
    directionChangedNotices: Object.fromEntries(
      referralsView.rows.flatMap((row) => (row.directionChangedOn === null ? [] : [[row.id, content.directionChangedFor(row.directionChangedOn)]]))
    ),
    emails: emails ? buildEmailsView(emails) : unavailableEmailsView(),
    emailBanner: emailBanner(req, emails),
    isRestored: req.query.deletion === "restored",
    isDocumentDeleted: req.query.document === "deleted",
    // From the session's capability alone, with no eligibility read: api decides whether this application may be
    // deleted, and refuses on the confirmation page by code. A session granted the capability since sign-in gets the
    // link within one token lifetime (the `/me` refresh); a forged visit without it meets the area gate and api.
    deleteHref: can(user, DELETE_APPLICATION) ? deletionConfirmationPath(found.id) : null,
    // Off the case, so it is unaffected by the referrals read and renders on a degraded panel too: the two are
    // different records, and a failed call to api's referral endpoint says nothing about the retired fields the
    // case itself carries. `null` when the case holds none of them, and the panel then shows no section.
    legacyReferral: buildLegacyReferralView(found as unknown as Record<string, unknown>),
    // Data rather than a label in `en`, as every other interpolated string on this page is: it carries
    // the case's count and api's threshold. The threshold is api's — enrolment-requirement.ts.
    witnessCount: witnessCountText(found.witnesses.length),
    en,
    cy
  });
};

/**
 * What a completed send comes back to, or `null` on an ordinary visit.
 *
 * `emails/[template]/send.ts` redirects here rather than rendering its own confirmation, so this is where the two
 * outcomes are worded: an email accepted by Notify, and a redundant send that api answered with the row it had
 * already written. Both are successes — see that file for why the second is not reported as a failure.
 *
 * **The link is only built for a row this case's history actually carries.** `emailId` is a query parameter and
 * therefore user input, so an invented one must not reach an `href`; without a match the banner still says what
 * happened and simply does not offer the link. A failed emails read has no history to check against, which is the
 * same answer.
 */
function emailBanner(req: Request, emails: Awaited<ReturnType<typeof findCaseEmails>> | null): EmailBanner | null {
  const outcome = req.query.email;
  if (outcome !== "sent" && outcome !== "already-sent") return null;

  const id = typeof req.query.emailId === "string" ? req.query.emailId : "";
  const known = emails?.history.some((email) => email.id === id) === true;

  // **The query string is user input, so the banner's words are gated on the history and not only its link.**
  // Telling a caseworker an applicant has been informed their application was refused, when they have not been, is
  // the failure decision 10 exists to prevent — and `?email=sent` alone used to be enough to produce that sentence
  // for anyone who could be handed a URL. An id the history does not carry means the parameter was fabricated or
  // the send it refers to belongs to another case, and neither is something to confirm.
  //
  // **A failed history read is the exception, and it stays confirmed.** `emails` is null when that read degraded
  // (see `unavailableEmailsView`), so there is nothing to check the id against — and suppressing the banner then
  // would lose a genuine confirmation for a send that did happen, which is the worse of the two errors. The link
  // is withheld because it cannot be built, and that is the same in both cases.
  if (emails !== null && !known) return null;

  return {
    text: outcome === "sent" ? en.emailSent : en.emailAlreadySent,
    href: known ? emailHref(req.params.id, id) : null
  };
}

/**
 * The link to one sent email, or null when api's id for it cannot be a path segment. The banner is additive, so an
 * unusable id loses the link and keeps the page and its confirmation, rather than 404ing a case that was found.
 */
function emailHref(caseId: string, emailId: string): string | null {
  try {
    return `${casePath(caseId)}/emails/${pathSegment(emailId, "Email id")}`;
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/** The success banner after a send: what happened, and where the email is if it can be linked to. */
interface EmailBanner {
  text: string;
  href: string | null;
}
