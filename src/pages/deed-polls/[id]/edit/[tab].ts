/**
 * One tab of a case as an editable form, ported from the prototype's `@Get(':id/edit/:tab')` and
 * `@Post(':id/edit/:tab')`.
 *
 * The view model is `buildEditView`, which decorates each field with its value, rule, options and
 * date parts so the template needs no per-field logic. State is re-derived by `updateDeedPoll` on
 * save, so this handler never computes it.
 *
 * **Validation re-renders rather than redirecting**, unlike the note and upload forms. Those carry
 * one field between them; this carries up to 46, and a redirect would discard everything the
 * caseworker had typed to fix a single bad year. The errors are per-field, so they must render
 * against their inputs, which a query string cannot express.
 *
 * Two checks, in this order:
 *  1. **Per-field input**, via `collectFormErrors` — is `99/99/abcd` even a date, is `12x` even a
 *     number? Must run first, because the cross-field rules compare dates and can say nothing useful
 *     about a pair where one side is unparseable, and because an unreadable number used to reach the
 *     patch as `null`, clearing the stored value (review finding E04). Both kinds are reported in one
 *     re-render, and nothing is written while either is wrong.
 *  2. **Cross-field rules**, via `updateDeedPoll`, which throws `InvalidInputError`. Caught and
 *     turned back into form errors: the domain is right to throw, since it also guards the API, and
 *     this page is right not to show a browser a JSON 400.
 */
import {
  buildEditView,
  buildErrorSummary,
  buildUpdatePatch,
  collectFormErrors,
  enrolmentWitnessWarning,
  FORM_TABS,
  type FormError,
  findDeedPoll,
  InvalidInputError,
  LEGACY_REFERRAL_TAB,
  NotFoundError,
  type TabDef,
  TEXTAREA_MAX_LENGTH,
  tabFor,
  updateDeedPoll
} from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { callerFromRequest, userFromRequest } from "../../../../auth/current-user.js";
import { casePath } from "../../../../case-path.js";
import { type DirectionNoticeModel, loadDirectionNotice } from "../../../../direction-notice/notice.js";
import { forLog } from "../../../../for-log.js";

const ENROLMENT_TAB = "enrolment";

const en = {
  titlePrefix: "Edit",
  errorSummaryTitle: "There is a problem",
  subgridIntro: "This section is managed as a list.",
  subgridLinkPrefix: "View",
  save: "Save",
  cancel: "Cancel",
  // The two answers of a nullable boolean's radios — see `nullable` on FieldDef.
  yes: "Yes",
  no: "No",
  // Shown when api refuses the save without naming a field. Its own wording is developer-facing — the
  // fallback in `failureFromResponse` is literally "deed-poll-api answered 400" — and
  // `.claude/rules/backend.md` forbids putting api's internal error text in front of a caseworker, so
  // this page's copy is rendered and api's is logged. Same treatment as the upload page.
  saveRefused: "The case could not be saved. Check the details and try again.",
  // The witness-shortfall banner's title and its way out. The sentence itself is view-model data, not a
  // label: it interpolates the case's count and api's threshold — see enrolment-requirement.ts.
  bannerTitle: "Important",
  // The Enrolment tab's Gazette choice, in the business's words. Its option labels are domain strings.
  gazetteChoiceLegend: "Publication in The Gazette",
  gazetteChoiceHint: "Please tick the option that applies for publication in The Gazette",
  gazetteDetailsHint: "If Customise publication is selected, please tick the details that should be published in The Gazette",
  gazetteTransgenderMinorNote: "First and middle names are never published for a transgender minor.",
  witnessWarningLink: "View the witnesses on this case",
  // Beside a field the case's `readOnlyFields` names (api#304), which today is only an online application's Fee
  // reference, its GOV.UK Pay payment ID.
  readOnlyFieldHint: "This comes from the online payment and cannot be changed."
};

// English content in the cy shape — see the note in ../../index.ts.
const cy = { ...en };

export const GET = async (req: Request, res: Response) => {
  // **The one slug that gets an answer of its own, before the case is even read.** `referral` was the "Referral
  // to Master" tab, retired by `referrals-admin-4` decision 2, and `tabFor`'s fallback would hand a caseworker
  // who bookmarked it the Application tab — 46 editable fields under a heading they did not ask for. The values
  // are read-only history on the Referrals panel now, so the bookmark is sent to where they are rather than
  // 404'd: the record it pointed at still exists, only the form for editing it does not.
  if (req.params.tab === LEGACY_REFERRAL_TAB.id) {
    return res.redirect(`${casePath(req.params.id)}#referrals`);
  }

  // Lenient on read: the tab id comes from a URL that may have been edited or bookmarked against an
  // older version, and showing the first tab is a harmless answer.
  const tab = tabFor(req.params.tab);
  const { found, directionNotice } = await readCase(req, res, tab);
  const { isAdmin } = userFromRequest(req);

  render(res, tab, found, { isAdmin }, directionNotice);
};

export const POST = async (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;

  // **Strict on write, deliberately unlike GET.** `tabFor` falls back to the first tab, which is
  // Application — 46 editable fields. `buildUpdatePatch` reads an absent checkbox as unticked, so
  // falling back here would untick every Application box and declaration from a body that never
  // mentioned them.
  // A mistyped tab in a POST target is not something to guess at.
  //
  // This is also what refuses the retired `referral` slug, which GET redirects: a form posted from a stale page
  // must not be answered by writing its fields onto the Application tab, and nothing accepts the retired fields
  // any more — they are out of `FORM_TABS` and so out of `EDITABLE_FIELDS`.
  const tab = FORM_TABS.find((candidate) => candidate.id === req.params.tab);
  if (!tab) {
    throw new NotFoundError(`Unknown tab ${req.params.tab}`);
  }
  // Before the write, so an id that cannot be redirected to is refused rather than saved and then refused.
  const caseHref = casePath(req.params.id);

  const fields = tab.sections.flatMap((section) => section.fields);

  const inputErrors = collectFormErrors(body, fields);
  if (inputErrors.length > 0) {
    return rerenderWithErrors(req, res, tab, inputErrors);
  }

  try {
    await updateDeedPoll(req.params.id, buildUpdatePatch(body, fields), callerFromRequest(req));
  } catch (error) {
    if (error instanceof InvalidInputError) {
      // A rejection that names no field still has to say something: `buildErrorSummary([])` is empty and
      // the template hides an empty summary, so the caseworker would get their tab back with no
      // indication the save failed. The field is deliberately blank — no input is implicated, and
      // `buildErrorSummary` then renders the message without a link.
      //
      // Naming no field also means the refusal is api's alone, since every local rejection attributes
      // itself. So api's wording is logged and this page's own copy is shown — see `en.saveRefused`.
      if (error.errors.length === 0) {
        console.error(`case save refused with no field named: ${forLog(error.message)}`);
        return rerenderWithErrors(req, res, tab, [{ field: "", message: en.saveRefused }]);
      }
      return rerenderWithErrors(req, res, tab, error.errors);
    }
    // Not a validation failure, so let it surface honestly rather than as an empty error summary
    // over a real fault.
    throw error;
  }

  // Back to the read-only detail, anchored at the tab just saved.
  res.redirect(`${caseHref}#${tab.id}`);
};

/**
 * Re-render with the SUBMITTED values, not the stored ones.
 *
 * Showing stored values would silently discard the caseworker's work and leave them staring at an
 * error against a field that now looks fine. `buildEditView`'s `submitted` argument replays the body
 * over the record for exactly that reason.
 */
async function rerenderWithErrors(req: Request, res: Response, tab: TabDef, errors: FormError[]) {
  const { found, directionNotice } = await readCase(req, res, tab);
  const { isAdmin } = userFromRequest(req);

  res.status(400);
  render(res, tab, found, { isAdmin }, directionNotice, req.body as Record<string, unknown>, errors);
}

/**
 * The case, and on the Enrolment tab alone the Master's direction (plan
 * `docs/plans/20261201-referral-direction-warning.md`): enrolling is where a direction such as "publish the last name
 * only" must be seen, and every other tab costs no referrals call. The referrals read runs beside the case read and
 * never fails the page; see `direction-notice/notice.ts`.
 */
async function readCase(req: Request, res: Response, tab: TabDef) {
  const caller = callerFromRequest(req);
  const caseRead = findDeedPoll(req.params.id, caller);
  const noticeRead =
    tab.id === ENROLMENT_TAB ? loadDirectionNotice(req.params.id, caseRead, caller, res.locals.locale as string | undefined) : Promise.resolve(null);
  // The notice first: it awaits the case read itself, so a failed case read rejects it with the case's own error and
  // nothing is left unobserved.
  const directionNotice = await noticeRead;

  return { found: await caseRead, directionNotice };
}

function render(
  res: Response,
  tab: TabDef,
  found: Awaited<ReturnType<typeof findDeedPoll>>,
  ctx: { isAdmin: boolean },
  directionNotice: DirectionNoticeModel | null,
  submitted?: Record<string, unknown>,
  errors?: FormError[]
) {
  const view = buildEditView(found as unknown as Record<string, unknown>, tab, ctx, submitted);

  res.render("deed-polls/edit", {
    ...view,
    caption: found.displayReference,
    // Driven by the case's state, not by what is being edited: a case short of witnesses is in that
    // condition on arrival, so the caseworker reads it before typing rather than after a refused save.
    // `null` on every tab that holds no enrolment date, and once the requirement is met — except that a
    // refusal api addressed to one of those dates carries the banner onto whatever tab was submitted,
    // which is how the merged-record case gets a way out. See enrolment-requirement.ts.
    witnessWarning: enrolmentWitnessWarning(
      tab,
      found.witnesses.length,
      (errors ?? []).map((error) => error.field)
    ),
    // Beside the witness warning and deliberately not merged with it: one is about the case's witnesses, the other
    // about what a Master directed. Null on every tab but Enrolment, and when there is no direction to show.
    directionNotice,
    // The limit `readFieldInput` enforces, so the advertised and enforced numbers cannot drift (review finding R15).
    textareaMaxLength: TEXTAREA_MAX_LENGTH,
    errors: errors ?? [],
    errorSummary: errors ? buildErrorSummary(errors, tab) : [],
    en,
    cy
  });
}
