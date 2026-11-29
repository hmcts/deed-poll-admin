/**
 * SSR document-upload form, ported from the prototype's `@Get(':id/documents/upload')` /
 * `@Post(...)`.
 *
 * Static, so it resolves before `[documentId]/file.ts` — `sortRoutes` orders by parameter count and
 * this has one fewer.
 *
 * The POST exports an **array** so the multipart parser runs before the handler — a shape
 * `simple-router` supports for exactly this. See `src/documents/upload.ts`.
 *
 * **The file cannot be preserved across a re-render**, because browsers do not repopulate a file
 * input — so unlike the note forms, a rejected upload always costs the caseworker the file selection.
 * The other three fields can be kept, and are: re-rendering still beats the prototype's `?error=`
 * redirect, which discarded the type and direction choices as well.
 *
 * Document types come from the reference table, so an empty table shows a message rather than an
 * unusable form with no options.
 *
 * **The browser's background submission asks for JSON** (plan 20261119-upload-precheck-and-gateway-fallback,
 * Decision 4): `src/assets/js/upload-precheck.ts` sends the form with `Accept: application/json`, and this route
 * answers that request alone with `{location}` or `{field, message, help?}` instead of a redirect or a re-render.
 * It is this one form's content negotiation on its own route, not an API: no other route answers JSON, and an
 * ordinary form post (no script) gets exactly what it always did.
 */
import {
  findDeedPoll,
  findDocumentTypes,
  InvalidInputError,
  MAX_UPLOAD_BYTES,
  NotFoundError,
  UPLOAD_CONTENT_ACTIVE_PDF,
  UPLOAD_CONTENT_UNSAFE_WORD,
  uploadDocument,
  uploadFormSchema,
  zodErrorToFieldErrors
} from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { callerFromRequest } from "../../../../auth/current-user.js";
import { casePath } from "../../../../case-path.js";
import { uploadRejection, uploadSingleFile } from "../../../../documents/upload.js";
import { forLog } from "../../../../for-log.js";

const en = {
  title: "Upload a document",
  heading: "Upload a document",
  fileLabel: "Choose a file",
  // Derived from the policy rather than restated, because a hint that disagrees with the limit is worse
  // than no hint: it told the caseworker 10MB while the limit was raised to 25MB, so the number they
  // were shown and the number enforced would have drifted apart the moment either changed.
  fileHint: `PDF, JPG, PNG, TIFF or Word (.docx), up to ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB. Legacy Word (.doc) files are not accepted.`,
  typeLabel: "Document type",
  typeEmpty: "Choose a type",
  nameLabel: "Name (optional)",
  nameHint: "Leave blank to use the file's own name.",
  directionLabel: "Direction",
  directionHint: "Incoming for documents received from the applicant, outgoing for documents we send.",
  submit: "Upload",
  cancel: "Cancel",
  errorSummaryTitle: "There is a problem",
  noTypes: "No document types have been set up, so a document cannot be filed yet.",
  // What a refusal from api that names no field says. api's own wording is developer-facing — and when
  // the body is not its JSON at all the message is the literal "deed-poll-api answered 413" — so it is
  // logged rather than rendered. A 413 reaches here whenever api's size limit is below this app's.
  uploadRefused: "The file could not be uploaded. Check the file is not too large and try again.",
  // What an unknown document type says. api's 404 text, or the adapter's "deed-poll-api answered 404", is logged
  // rather than rendered, for the same reason as `uploadRefused` (review finding R13).
  unknownDocumentType: "Select a document type from the list",
  // Shown for the refusals a caseworker can act on (scripts, macros, attached files), and with the gateway fallback.
  resaveHelp:
    "Ask the applicant for a copy without them if you can. If you save a new copy yourself (for example, Print then Save as PDF), check every page is complete and readable before you upload it, and keep the original.",
  // What the browser shows when the upload got no answer from this service: a 5xx in front of it, or no connection.
  gatewayFallback: "The file could not be uploaded. Try again. If it is a PDF or Word document, it may contain scripts, macros or attached files",
  // What the browser shows when admin itself failed (api unreachable, say): an outage, not a hint about the file.
  serviceProblem: "The file could not be uploaded because of a problem with the service. Try again later."
};

// English content in the cy shape — see the note in ../../index.ts.
const cy = { ...en };

const directionOptions = [
  { value: "Incoming", text: "Incoming" },
  { value: "Outgoing", text: "Outgoing" }
];

export const GET = async (req: Request, res: Response) => {
  await render(req, res, {});
};

const handler = async (req: Request, res: Response) => {
  // Before the upload, so an id that cannot be redirected to is refused rather than uploaded to and then refused.
  const caseHref = casePath(req.params.id);
  // The parser records its own rejections rather than throwing them, because re-rendering this form
  // is this handler's job and an error handler could not know which form to re-render. See
  // ../../../../documents/upload.ts.
  const rejected = uploadRejection(res);
  if (rejected) {
    const first = rejected.errors[0];
    return rerender(req, res, first?.field ?? "file", first?.message ?? rejected.message);
  }

  const body = req.body as Record<string, string>;
  const parsed = uploadFormSchema.safeParse({
    documentTypeId: body.documentTypeId || undefined,
    name: body.name || undefined,
    direction: body.direction || undefined
  });

  if (!parsed.success) {
    const [first] = zodErrorToFieldErrors(parsed.error);
    return rerender(req, res, first?.field ?? "documentTypeId", first?.message ?? "Check the form");
  }

  try {
    await uploadDocument(
      req.params.id,
      parsed.data.documentTypeId,
      req.file,
      { name: parsed.data.name, direction: parsed.data.direction },
      callerFromRequest(req)
    );
  } catch (error) {
    // A missing file arrives as an InvalidInputError against `file` from the domain, which owns that
    // message so this page and any other caller give the same one. api's own rejections arrive the same
    // way, carrying its field names — which are this form's field names, so an error against
    // `documentTypeId` still lands on the control the caseworker used. An unknown document type
    // arrives as NotFoundError: a 404 would be wrong here, because they picked from a list this page
    // rendered, so it belongs against the field they chose from, in this page's words.
    //
    // A refusal naming NO field is api's alone — every local rejection attributes itself — so its
    // developer-facing wording is logged and this page's own copy is rendered.
    if (error instanceof InvalidInputError) {
      const first = error.errors[0];
      if (!first) console.error(`document upload refused with no field named: ${forLog(error.message)}`);
      return rerender(req, res, first?.field ?? "file", first?.message ?? en.uploadRefused);
    }
    if (error instanceof NotFoundError) {
      console.error(`document upload refused an unknown document type: ${forLog(error.message)}`);
      return rerender(req, res, "documentTypeId", en.unknownDocumentType);
    }
    throw error;
  }

  const location = `${caseHref}#documents`;
  if (wantsJson(req)) {
    return res.status(200).json({ location });
  }
  res.redirect(location);
};

export const POST = [uploadSingleFile(), handler];

async function rerender(req: Request, res: Response, field: string, message: string) {
  res.status(400);
  if (wantsJson(req)) {
    // The page the script is on already has the case and the types, so nothing is read for this answer.
    return res.json({ field, message, ...(needsResaveHelp(field, message) ? { help: "resave" } : {}) });
  }
  await render(req, res, { field, message });
}

/** Only the script's background submission asks for JSON first; a browser's own form post asks for HTML. */
function wantsJson(req: Request): boolean {
  return req.accepts(["html", "json"]) === "json";
}

/** api's two refusals a caseworker can act on, recognised by api's own words (copied in Task 0). */
function needsResaveHelp(field: string | undefined, message: string | undefined): boolean {
  return field === "file" && (message === UPLOAD_CONTENT_ACTIVE_PDF || message === UPLOAD_CONTENT_UNSAFE_WORD);
}

async function render(req: Request, res: Response, error: { field?: string; message?: string }) {
  const caller = callerFromRequest(req);
  const [found, types] = await Promise.all([findDeedPoll(req.params.id, caller), findDocumentTypes(caller)]);

  res.render("deed-polls/document-upload", {
    case: found,
    // The file input is never repopulated, so only the choices are replayed.
    values: (req.body ?? {}) as Record<string, string>,
    // `name` is nullable on the wire, so the id is the fallback: an option with no text is selectable,
    // invisible and unreadable to a screen reader. `documents-view.ts` handles the same nullability.
    documentTypes: [{ value: "", text: en.typeEmpty }, ...types.map((type) => ({ value: type.id, text: type.name ?? type.id }))],
    hasTypes: types.length > 0,
    directionOptions,
    errorField: error.field ?? null,
    errorMessage: error.message ?? null,
    showResaveHelp: needsResaveHelp(error.field, error.message),
    en,
    cy
  });
}
