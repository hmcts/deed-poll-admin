import {
  type Caller,
  ForbiddenError,
  findGazetteResendRecipient,
  findGazetteStatus,
  formatTimestamp,
  GazetteRefusalError,
  NotFoundError,
  submitGazetteResend,
  TooManyRequestsError,
  UnauthorizedError
} from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { callerFromRequest } from "../../../../../auth/current-user.js";
import {
  type GazetteResendJourney,
  newGazetteResendJourney,
  openGazetteResendJourney,
  sealGazetteResendJourney
} from "../../../../../gazette/resend-journey.js";
import { gazetteSendTimeLeft } from "../../../../../gazette/send-deadline.js";
import { pathSegment } from "../../../../../path-segment.js";

const en = {
  title: "Resend the Gazette email",
  heading: "Resend the Gazette email",
  intro: "A new email with fresh download links to the same spreadsheets will be sent. Nothing about the applications changes.",
  firstSent: "First sent",
  count: "Number of applications",
  adults: "Adult applications",
  minors: "Minor applications",
  recipient: "Recipient email address",
  unknown: "Not recorded",
  savedRecipient: "This is the Gazette recipient saved now. It may differ from the recipient of the first email.",
  confirm: "I have checked the recipient and want to send this email again",
  send: "Resend email",
  cancel: "Cancel",
  backToRequest: "Back to the Gazette request",
  mustConfirm: "Confirm the recipient before sending the email again",
  recoverHeading: "Check this resend",
  unknownOutcome:
    "The resend may have been requested, but no answer came back. Do not send it again. Check this resend to find out what happened; it repeats the same request and cannot send a second email.",
  check: "Check this resend",
  notSent: "The email has not been resent because there was not enough time left to send it safely. Confirm and send it again.",
  notChecked: "The resend could not be checked because there was not enough time left to check it safely. Check this resend again.",
  RECIPIENT_CHANGED: "The recipient changed while you were reading this page. Nothing was sent. Check the recipient now shown and confirm again.",
  RECIPIENT_NOT_CONFIGURED: "No Gazette recipient is saved, so the email cannot be resent. A Delivery Manager must set the recipient first.",
  FILES_UNAVAILABLE: "The spreadsheets are no longer kept, so this email cannot be resent here.",
  BATCH_NOT_SENT: "This request is not a sent request, so it cannot be resent from here.",
  RESEND_IN_PROGRESS: "A resend of this request is already in progress. Check the request page for its progress before trying again.",
  GAZETTE_UNAVAILABLE: "Sending to the Gazette is not available now. Nothing was sent. Check with support before trying again.",
  REQUEST_KEY_REUSED: "This confirmation has already been used with different details. Check the request page for the resends already made.",
  refused: "The email could not be resent. Nothing was sent. Check the request page before trying again.",
  forbidden: "You do not have access to resend this email. Nothing was sent.",
  tooMany: "Too many requests have been made. Wait a short time, then press Resend email again. Nothing more than one email can result.",
  tooManyCheck: "Too many requests have been made. Wait a short time, then press Check this resend again. Nothing more than one email can result.",
  unavailable: "The request could not be checked, so no resend was made. Try again shortly.",
  invalid: "This confirmation is not valid. Nothing was sent. Open the Gazette request and start the resend again.",
  expired: "This confirmation has expired. Check the resend history on the request page before starting again.",
  expiredHeading: "Confirmation expired"
};
const cy = { ...en };

export const GET = async (req: Request, res: Response) => {
  const batchId = String(req.params.batchId);
  // Before any read: the links back are built from it, and a dot-only id would name another page.
  const path = requestPath(batchId);
  const caller = callerFromRequest(req);
  try {
    const [status, recipient] = await Promise.all([findGazetteStatus(batchId, caller), findGazetteResendRecipient(batchId, caller)]);
    if (status.state !== "Sent") return stopped(res, path, "BATCH_NOT_SENT", 409);
    if (!status.filesAvailableUntil || status.filesAvailableUntil.getTime() <= Date.now()) return stopped(res, path, "FILES_UNAVAILABLE", 409);
    if (!recipient.recipientEmail) return stopped(res, path, "RECIPIENT_NOT_CONFIGURED", 409);
    const journey = newGazetteResendJourney({
      batchId,
      recipientRevision: recipient.recipientRevision,
      recipientEmail: recipient.recipientEmail,
      sentAt: status.sentAt?.toISOString() ?? null,
      caseCount: status.caseCount,
      adultCount: status.adultCount ?? null,
      minorCount: status.minorCount ?? null
    });
    return await draw(req, res, path, "confirm", journey);
  } catch (error) {
    return readFailed(res, path, error);
  }
};

export const POST = async (req: Request, res: Response) => {
  const batchId = String(req.params.batchId);
  const path = requestPath(batchId);
  const journey = await openGazetteResendJourney(req, batchId);
  if (journey === "expired") return stopped(res, path, "expired", 400, "expiredHeading");
  if (!journey) return stopped(res, path, "invalid", 400);
  const action: unknown = req.body?.action;
  if (action === "check" && journey.sealed) return submit(req, res, path, journey);
  if (action === "send" && !journey.sealed) {
    if (req.body?.confirmed !== "yes") return draw(req, res, path, "confirm", journey, "mustConfirm", 400);
    return submit(req, res, path, journey);
  }
  return stopped(res, path, "invalid", 400);
};

async function submit(req: Request, res: Response, path: string, journey: GazetteResendJourney) {
  const timeoutMs = gazetteSendTimeLeft(res);
  // No call means nothing admitted, so the journey and its key stand unchanged.
  if (timeoutMs === null) {
    return journey.sealed ? draw(req, res, path, "recover", journey, "notChecked", 503) : draw(req, res, path, "confirm", journey, "notSent", 503);
  }
  const caller = callerFromRequest(req);
  try {
    const resend = await submitGazetteResend(journey.batchId, { recipientRevision: journey.recipientRevision }, journey.key, caller, { timeoutMs });
    return res.redirect(303, `${path}?resent=${resend.state}`);
  } catch (error) {
    if (error instanceof UnauthorizedError) throw error;
    if (error instanceof ForbiddenError) {
      console.error("Gazette resend refused for lack of access");
      return stopped(res, path, "forbidden", 403);
    }
    if (error instanceof TooManyRequestsError) {
      if (error.retryAfterSeconds !== null) res.setHeader("Retry-After", String(error.retryAfterSeconds));
      return draw(req, res, path, journey.sealed ? "recover" : "confirm", journey, journey.sealed ? "tooManyCheck" : "tooMany", 429);
    }
    if (error instanceof GazetteRefusalError) return refused(req, res, path, error.refusal.code, caller, journey);
    console.error("Gazette resend outcome unknown");
    // From here only the same request may be repeated: never a new key, never a re-read of the case to guess.
    return draw(req, res, path, "recover", { ...journey, sealed: true }, "unknownOutcome", 503);
  }
}

// A published refusal proves nothing was admitted. Only a changed recipient has a way forward on this page.
async function refused(req: Request, res: Response, path: string, code: GazetteRefusalError["refusal"]["code"], caller: Caller, journey: GazetteResendJourney) {
  if (code === "RECIPIENT_CHANGED") {
    try {
      const recipient = await findGazetteResendRecipient(journey.batchId, caller);
      if (recipient.recipientEmail) {
        // Nothing was admitted under the old key, so the changed confirmation is a new one with its own key.
        const fresh = newGazetteResendJourney({ ...journey, recipientRevision: recipient.recipientRevision, recipientEmail: recipient.recipientEmail });
        return draw(req, res, path, "confirm", fresh, "RECIPIENT_CHANGED", 409);
      }
      return stopped(res, path, "RECIPIENT_NOT_CONFIGURED", 409);
    } catch (error) {
      return readFailed(res, path, error);
    }
  }
  const sentence = code in en ? (code as keyof typeof en) : "refused";
  return stopped(res, path, sentence, code === "GAZETTE_UNAVAILABLE" ? 503 : 409);
}

function readFailed(res: Response, path: string, error: unknown) {
  if (error instanceof NotFoundError || error instanceof ForbiddenError || error instanceof UnauthorizedError) throw error;
  console.error("Gazette resend confirmation unavailable");
  return stopped(res, path, "unavailable", 503);
}

function requestPath(batchId: string): string {
  return `/deed-polls/gazette/requests/${pathSegment(batchId, "Gazette batch id")}`;
}

function stopped(res: Response, path: string, message: keyof typeof en, status: number, heading: keyof typeof en = "heading") {
  const content = res.locals.locale === "cy" ? cy : en;
  return res.status(status).render("deed-polls/gazette/requests/[batchId]/resend", {
    en,
    cy,
    view: "stopped",
    title: content[heading],
    heading: content[heading],
    message: content[message],
    path
  });
}

async function draw(
  req: Request,
  res: Response,
  path: string,
  view: "confirm" | "recover",
  journey: GazetteResendJourney,
  message?: keyof typeof en,
  status = 200
) {
  const content = res.locals.locale === "cy" ? cy : en;
  const heading = view === "recover" ? content.recoverHeading : content.heading;
  return res.status(status).render("deed-polls/gazette/requests/[batchId]/resend", {
    en,
    cy,
    view,
    title: heading,
    heading,
    path,
    action: `${path}/resend`,
    journey: await sealGazetteResendJourney(req, journey),
    batch: {
      sentAt: journey.sentAt ? formatTimestamp(new Date(journey.sentAt)) : content.unknown,
      caseCount: journey.caseCount,
      adultCount: journey.adultCount ?? content.unknown,
      minorCount: journey.minorCount ?? content.unknown,
      recipientEmail: journey.recipientEmail
    },
    message: message ? content[message] : null,
    errorList: message === "mustConfirm" ? [{ text: content.mustConfirm, href: "#confirmed" }] : []
  });
}
