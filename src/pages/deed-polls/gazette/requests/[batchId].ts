import {
  buildPaging,
  ForbiddenError,
  findGazetteMembers,
  findGazetteResends,
  findGazetteStatus,
  formatTimestamp,
  NotFoundError,
  parsePage,
  UnauthorizedError
} from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { callerFromRequest } from "../../../../auth/current-user.js";
import { pathSegment } from "../../../../path-segment.js";

const en = {
  title: "Gazette request",
  heading: "Gazette request",
  back: "Gazette requests",
  history: "Send history",
  refresh: "Refresh status",
  Preparing: "Preparing",
  Sending: "Sending",
  Sent: "Sent",
  NotSent: "Not sent",
  Uncertain: "Outcome uncertain",
  preparing: "The request is being prepared. Refresh the status to check progress. Do not start another send for these applications.",
  sending: "The email is being sent. Refresh the status to check progress. Do not start another send for these applications.",
  sent: "The email has been accepted for sending. This does not confirm delivery or publication in the Gazette.",
  notSent: "The email was not sent. A new review and confirmation are needed before another attempt.",
  uncertain: "The email may have been sent. Do not send these applications again. Contact support to investigate this request.",
  unknown: "Not recorded",
  legacy: "Some details were not recorded for older sends.",
  status: "Status",
  submitted: "Submitted at",
  by: "Submitted by",
  recipient: "Recipient email address",
  sentAt: "Sent at",
  count: "Number of applications",
  adults: "Adult applications",
  minors: "Minor applications",
  membersHeading: "Applications in this request",
  reference: "Application reference",
  frozen: "These references were recorded with the request. They do not change when an application is edited.",
  empty: "No application references were recorded.",
  emptyPage: "There are no application references on this page.",
  firstPage: "Go to the first page",
  unavailable: "The request status could not be loaded. The email may have been sent. Do not start another send. Refresh the status or contact support.",
  membersUnavailable: "Application references could not be loaded. Refresh the status to try again.",
  resentSent: "The email has been sent again.",
  resentPreparing: "The resend is being prepared. Refresh the status to check progress.",
  resentSending: "The resend is being sent. Refresh the status to check progress.",
  resentNotSent: "The resend was not sent. See the resend history below.",
  resentUncertain: "The resend may have been sent. Do not resend again. Contact support to investigate.",
  resend: "Resend this email",
  keptUntilFor: (date: string) => `The spreadsheets are kept until ${date}.`,
  filesGone: "The spreadsheets are no longer kept, so this email cannot be resent here.",
  resendsHeading: "Resends",
  resendsUnavailable: "The resend history could not be loaded. Refresh the status to try again.",
  resendDate: "Date",
  resendBy: "Sent by",
  resendRecipient: "Recipient",
  resendStatus: "Status",
  pagingLabel: "Pages of application references",
  pagingSummaryFor: (first: number, last: number, total: number) => `${first} to ${last} of ${total} applications`
};
const cy = {
  title: "Cais Gazette",
  heading: "Cais Gazette",
  back: "Ceisiadau Gazette",
  history: "Hanes anfon",
  refresh: "Adnewyddu’r statws",
  Preparing: "Yn paratoi",
  Sending: "Yn anfon",
  Sent: "Anfonwyd",
  NotSent: "Heb ei anfon",
  Uncertain: "Canlyniad ansicr",
  preparing: "Mae’r cais yn cael ei baratoi. Adnewyddwch y statws i weld y cynnydd. Peidiwch â dechrau anfon y ceisiadau hyn eto.",
  sending: "Mae’r e-bost yn cael ei anfon. Adnewyddwch y statws i weld y cynnydd. Peidiwch â dechrau anfon y ceisiadau hyn eto.",
  sent: "Mae’r e-bost wedi’i dderbyn i’w anfon. Nid yw hyn yn cadarnhau ei fod wedi cyrraedd na’i fod wedi’i gyhoeddi yn y Gazette.",
  notSent: "Ni anfonwyd yr e-bost. Mae angen adolygiad a chadarnhad newydd cyn rhoi cynnig arall arni.",
  uncertain: "Efallai fod yr e-bost wedi’i anfon. Peidiwch ag anfon y ceisiadau hyn eto. Cysylltwch â’r gwasanaeth cymorth i ymchwilio i’r cais hwn.",
  unknown: "Heb ei gofnodi",
  legacy: "Ni chofnodwyd rhai manylion ar gyfer cofnodion anfon hŷn.",
  status: "Statws",
  submitted: "Cyflwynwyd am",
  by: "Cyflwynwyd gan",
  recipient: "Cyfeiriad e-bost y derbynnydd",
  sentAt: "Anfonwyd am",
  count: "Nifer y ceisiadau",
  adults: "Ceisiadau oedolion",
  minors: "Ceisiadau plant",
  membersHeading: "Ceisiadau yn y cais hwn",
  reference: "Cyfeirnod y cais",
  frozen: "Cofnodwyd y cyfeirnodau hyn gyda’r cais. Nid ydynt yn newid pan fydd cais yn cael ei olygu.",
  empty: "Ni chofnodwyd cyfeirnodau ceisiadau.",
  emptyPage: "Nid oes cyfeirnodau ceisiadau ar y dudalen hon.",
  firstPage: "Ewch i’r dudalen gyntaf",
  unavailable:
    "Ni ellid llwytho statws y cais. Efallai fod yr e-bost wedi’i anfon. Peidiwch â dechrau anfon eto. Adnewyddwch y statws neu cysylltwch â’r gwasanaeth cymorth.",
  membersUnavailable: "Ni ellid llwytho cyfeirnodau ceisiadau. Adnewyddwch y statws i roi cynnig arall arni.",
  resentSent: "The email has been sent again.",
  resentPreparing: "The resend is being prepared. Refresh the status to check progress.",
  resentSending: "The resend is being sent. Refresh the status to check progress.",
  resentNotSent: "The resend was not sent. See the resend history below.",
  resentUncertain: "The resend may have been sent. Do not resend again. Contact support to investigate.",
  resend: "Ailanfon’r e-bost hwn",
  keptUntilFor: (date: string) => `Cedwir’r taenlenni tan ${date}.`,
  filesGone: "Nid yw’r taenlenni’n cael eu cadw mwyach, felly ni ellir ailanfon yr e-bost hwn yma.",
  resendsHeading: "Ailanfon",
  resendsUnavailable: "Ni ellid llwytho’r hanes ailanfon. Adnewyddwch y statws i roi cynnig arall arni.",
  resendDate: "Dyddiad",
  resendBy: "Anfonwyd gan",
  resendRecipient: "Derbynnydd",
  resendStatus: "Statws",
  pagingLabel: "Tudalennau cyfeirnodau ceisiadau",
  pagingSummaryFor: (first: number, last: number, total: number) => `${first} i ${last} o ${total} o geisiadau`
};

export const GET = async (req: Request, res: Response) => {
  const content = res.locals.locale === "cy" ? cy : en;
  const batchId = String(req.params.batchId);
  // Before either read: the paging links are built from it, and a dot-only id would name the request list instead.
  const path = `/deed-polls/gazette/requests/${pathSegment(batchId, "Gazette batch id")}`;
  const caller = callerFromRequest(req);
  const [statusResult, membersResult] = await Promise.allSettled([
    findGazetteStatus(batchId, caller),
    findGazetteMembers(batchId, { page: parsePage(req.query.page) }, caller)
  ]);
  if (statusResult.status === "rejected") {
    const error = statusResult.reason;
    if (error instanceof NotFoundError || error instanceof ForbiddenError || error instanceof UnauthorizedError) throw error;
    console.error("Gazette request status unavailable");
    res.status(503).render("deed-polls/gazette/requests/[batchId]", { en, cy, isUnavailable: true });
    return;
  }
  const status = statusResult.value;
  const explanations = { Preparing: content.preparing, Sending: content.sending, Sent: content.sent, NotSent: content.notSent, Uncertain: content.uncertain };
  const rows = [
    { key: { text: content.status }, value: { text: content[status.state] } },
    { key: { text: content.submitted }, value: { text: status.submittedAt ? formatTimestamp(status.submittedAt) : content.unknown } },
    { key: { text: content.by }, value: { text: status.submittedBy ?? content.unknown } },
    { key: { text: content.recipient }, value: { text: status.recipientEmail ?? content.unknown } },
    { key: { text: content.sentAt }, value: { text: status.sentAt ? formatTimestamp(status.sentAt) : content.unknown } },
    { key: { text: content.count }, value: { text: status.caseCount } },
    { key: { text: content.adults }, value: { text: status.adultCount ?? content.unknown } },
    { key: { text: content.minors }, value: { text: status.minorCount ?? content.unknown } }
  ];
  // Membership is additive: its failure must not turn a known outcome into an unknown one.
  if (membersResult.status === "rejected") console.error("Gazette request membership unavailable");
  const resentBanner = resentSentence(req.query.resent, content);
  const resendOffer = buildResendOffer(status, content);
  const resends = await readResends(batchId, status, content, caller);
  const members = membersResult.status === "fulfilled" ? membersResult.value : null;
  const paging = members ? buildPaging(members, (page) => `${path}?page=${page}`) : null;
  res.render("deed-polls/gazette/requests/[batchId]", {
    en,
    cy,
    rows,
    explanation: explanations[status.state],
    hasMissingDetails: status.submittedAt == null || status.recipientEmail == null,
    resentBanner,
    resendOffer,
    resendHref: `${path}/resend`,
    resends,
    members,
    paging,
    path,
    isBeyondEnd: members && members.total > 0 && members.page > members.totalPages,
    pagingSummary: paging && paging.first !== 0 ? content.pagingSummaryFor(paging.first, paging.last, paging.total) : ""
  });
};

// Only a state the resend itself can report picks a sentence, so the query cannot carry text onto the page.
function resentSentence(value: unknown, content: typeof en): string | null {
  const sentences: Record<string, string> = {
    Sent: content.resentSent,
    Preparing: content.resentPreparing,
    Sending: content.resentSending,
    NotSent: content.resentNotSent,
    Uncertain: content.resentUncertain
  };
  return typeof value === "string" && Object.hasOwn(sentences, value) ? sentences[value] : null;
}

// A resend is offered only for a Sent batch whose stored spreadsheets are still kept; every other state keeps its own sentence.
function buildResendOffer(status: GazetteStatus, content: typeof en) {
  if (status.state !== "Sent") return null;
  if (status.filesAvailableUntil && status.filesAvailableUntil.getTime() > Date.now()) {
    return { canResend: true, sentence: content.keptUntilFor(formatTimestamp(status.filesAvailableUntil)) };
  }
  return { canResend: false, sentence: content.filesGone };
}

// Additive: a failed read is its own state, never an empty history.
async function readResends(batchId: string, status: GazetteStatus, content: typeof en, caller: ReturnType<typeof callerFromRequest>) {
  if (status.state !== "Sent" || !status.resendCount) return null;
  try {
    const { resends } = await findGazetteResends(batchId, caller);
    const ordered = [...resends].sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime());
    return {
      failed: false,
      rows: ordered.map((resend) => [
        { text: formatTimestamp(resend.submittedAt) },
        { text: resend.submittedBy },
        { text: resend.recipientEmail },
        { text: content[resend.state] }
      ])
    };
  } catch {
    console.error("Gazette resend history unavailable");
    return { failed: true, rows: [] };
  }
}

type GazetteStatus = Awaited<ReturnType<typeof findGazetteStatus>>;
