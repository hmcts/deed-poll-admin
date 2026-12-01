/**
 * The upload form, checked in the browser and sent in the background (plan
 * 20261119-upload-precheck-and-gateway-fallback, Decisions 4 and 5).
 *
 * **A file api would refuse never leaves the browser.** The chosen file goes through the same content rules as
 * api's (`checkUploadContent`), and a refusal is shown on the form in api's words. That is a shortcut for the
 * caseworker, never the control: the server and api check everything again.
 *
 * **A failure in front of admin is shown on the form, not on Front Door's page.** The form is posted with `fetch`
 * and `Accept: application/json`, which the upload route alone answers with `{location}` or `{field, message,
 * help?}`. Every answer admin sends carries `X-Deed-Poll-Admin` (`src/admin-response-marker.ts`), so one that does
 * not, whatever its status, or no connection at all, came from in front of admin and puts the gateway sentence on the
 * file field: on 2026-11-19 a PDF with scripts was reset by the hub firewall and the caseworker saw a generic 502.
 * Admin's own non-JSON answers are said in this service's words without leaving the form, never written over the
 * page (Aspen's review: a written page's scripts never start): a 429 says how long to wait, a 5xx says the service
 * has a problem (not that the file may contain scripts), and a 403 or 404 reloads the page so its real answer shows.
 *
 * With no script the form posts as it always did. Nothing about the file is logged.
 */
import { checkUploadContent } from "../../../libs/deed-poll/src/documents/upload-content-check.js";
import { MAX_UPLOAD_BYTES } from "../../../libs/deed-poll/src/documents/upload-policy.js";
import { ADMIN_RESPONSE_HEADER } from "../../admin-response-marker.js";

const SELECTOR = 'form[data-module="app-upload-precheck"]';
const HELP_SELECTOR = "[data-upload-resave-help]";
const CLIENT_MARK = "data-upload-precheck-error";

/** Wired up from `index.ts` on every page, and a no-op on the ones with no upload form. */
export function initUploadPrecheck(): void {
  const form = document.querySelector<HTMLFormElement>(SELECTOR);
  if (form === null) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Read now, synchronously: the type-ahead's own submit listener has just set the select from its text.
    void submit(form, new FormData(form));
  });
}

async function submit(form: HTMLFormElement, body: FormData): Promise<void> {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])');
  setBusy(form, button, true);
  let navigating = false;
  try {
    let refused: Awaited<ReturnType<typeof checkUploadContent>>;
    try {
      const file = form.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0];
      // A file over the limit is refused on its size alone, without reading 25 MB into memory.
      const bytes = !file || file.size > MAX_UPLOAD_BYTES ? new Uint8Array() : new Uint8Array(await file.arrayBuffer());
      refused = file ? await checkUploadContent(bytes, file.type, file.size) : undefined;
    } catch {
      // The browser could not read the file (moved or changed on disk since it was chosen), or the check itself
      // failed: post the form the plain way, exactly as with no script, rather than leave the click doing nothing.
      navigating = true;
      form.submit();
      return;
    }
    if (refused) {
      showError(form, refused.field, refused.message, refused.help === "resave");
      return;
    }
    navigating = await send(form, body);
  } finally {
    if (!navigating) setBusy(form, button, false);
  }
}

/** Posts the form and handles each answer; true when the page is being replaced, so nothing is restored. */
async function send(form: HTMLFormElement, body: FormData): Promise<boolean> {
  let response: Response;
  try {
    response = await fetch(form.action, { method: "POST", body, redirect: "manual", headers: { Accept: "application/json" }, credentials: "same-origin" });
  } catch {
    showGatewayFallback(form);
    return false;
  }
  try {
    return await answer(form, response);
  } catch {
    // An answer whose body could not be read is no answer from admin.
    showGatewayFallback(form);
    return false;
  }
}

/** Each kind of answer to the background post; true when the page is being replaced. */
async function answer(form: HTMLFormElement, response: Response): Promise<boolean> {
  if (response.type === "opaqueredirect") {
    // The session has gone and sign-in wants a navigation; the file has to be chosen again, as browsers never keep it.
    location.reload();
    return true;
  }
  if (response.headers.get(ADMIN_RESPONSE_HEADER) !== "1") {
    // Not admin's answer at all: a block page, a size limit or a 502 from a hop in front of it.
    showGatewayFallback(form);
    return false;
  }
  if ((response.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await response.json().catch(() => null)) as UploadAnswer | null;
    const target = response.status === 200 ? sameOriginPath(body?.location) : undefined;
    if (target !== undefined) {
      location.assign(target);
      return true;
    }
    if (response.status === 400 && typeof body?.field === "string" && typeof body.message === "string") {
      showError(form, body.field, body.message, body.help === "resave");
      return false;
    }
    showError(form, "file", form.dataset.serviceProblem ?? "", false);
    return false;
  }
  if (response.status === 429) {
    showError(form, "file", tooManyRequests(form, response.headers.get("retry-after")), false);
    return false;
  }
  if (response.status >= 500) {
    // Admin's own failure (api unreachable, say): the file is not the problem, so neither the hint nor the help.
    showError(form, "file", form.dataset.serviceProblem ?? "", false);
    return false;
  }
  // Admin's own 403 or 404 page: reloading shows it as a navigation, with its scripts running, and changes nothing.
  location.reload();
  return true;
}

/** Admin's 429 page's own words, on the form: the limit, then how long to wait when api or the limiter said. */
function tooManyRequests(form: HTMLFormElement, retryAfter: string | null): string {
  const seconds = retryAfter !== null && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null;
  // Rounded up and never below one, as errors.ts does, because "try again in 0 minutes" reads as "now".
  const minutes = seconds === null ? null : Math.max(1, Math.ceil(seconds / 60));
  let wait = form.dataset.tryAgainLater;
  if (minutes === 1) {
    wait = form.dataset.tryAgainInOneMinute;
  } else if (minutes !== null) {
    wait = form.dataset.tryAgainInMinutes?.replace("{minutes}", String(minutes));
  }
  return [form.dataset.tooManyRequests, wait].filter(Boolean).join(". ");
}

/**
 * The address to go to, only if the browser resolves it to this site: a string test is not enough, because a browser
 * reads `/\host` as `//host`.
 */
function sameOriginPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value, location.href);
    return url.origin === location.origin ? `${url.pathname}${url.search}${url.hash}` : undefined;
  } catch {
    return undefined;
  }
}

function showGatewayFallback(form: HTMLFormElement): void {
  showError(form, "file", form.dataset.gatewayFallback ?? "", true);
}

/** The GOV.UK error summary and the field's error, drawn as the template draws them, replacing any earlier ones. */
function showError(form: HTMLFormElement, field: string, message: string, help: boolean): void {
  clearErrors(form);
  const column = form.parentElement;
  const control = document.getElementById(field);
  const group = control?.closest(".govuk-form-group");

  const summary = document.createElement("div");
  summary.className = "govuk-error-summary";
  summary.setAttribute(CLIENT_MARK, "");
  summary.tabIndex = -1;
  const alert = document.createElement("div");
  alert.setAttribute("role", "alert");
  const title = document.createElement("h2");
  title.className = "govuk-error-summary__title";
  title.textContent = form.dataset.errorSummaryTitle ?? "";
  const list = document.createElement("ul");
  list.className = "govuk-list govuk-error-summary__list";
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = `#${field}`;
  link.textContent = message;
  item.append(link);
  list.append(item);
  const body = document.createElement("div");
  body.className = "govuk-error-summary__body";
  body.append(list);
  alert.append(title, body);
  summary.append(alert);
  column?.prepend(summary);

  if (control && group) {
    group.classList.add("govuk-form-group--error");
    const error = document.createElement("p");
    error.id = `${field}-error`;
    error.className = "govuk-error-message";
    error.setAttribute(CLIENT_MARK, "");
    const prefix = document.createElement("span");
    prefix.className = "govuk-visually-hidden";
    prefix.textContent = "Error:";
    error.append(prefix, ` ${message}`);
    control.before(error);
    control.setAttribute("aria-describedby", [control.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
    if (control instanceof HTMLInputElement && control.type === "file") control.classList.add("govuk-file-upload--error");
  }
  const helpText = form.querySelector<HTMLElement>(HELP_SELECTOR);
  if (helpText) helpText.hidden = !help;
  summary.focus();
}

/** Removes the server's and this script's errors, so only the newest answer shows. */
function clearErrors(form: HTMLFormElement): void {
  form.parentElement?.querySelectorAll(".govuk-error-summary").forEach((summary) => {
    summary.remove();
  });
  form.querySelectorAll(".govuk-error-message").forEach((error) => {
    const control = error.id ? form.querySelector(`[aria-describedby~="${error.id}"]`) : null;
    if (control) {
      const rest = (control.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== error.id);
      if (rest.length) control.setAttribute("aria-describedby", rest.join(" "));
      else control.removeAttribute("aria-describedby");
    }
    error.remove();
  });
  form.querySelectorAll(".govuk-form-group--error").forEach((group) => {
    group.classList.remove("govuk-form-group--error");
  });
  form.querySelectorAll(".govuk-file-upload--error, .govuk-select--error, .govuk-input--error").forEach((control) => {
    control.classList.remove("govuk-file-upload--error", "govuk-select--error", "govuk-input--error");
  });
  const helpText = form.querySelector<HTMLElement>(HELP_SELECTOR);
  if (helpText) helpText.hidden = true;
}

function setBusy(form: HTMLFormElement, button: HTMLButtonElement | null, busy: boolean): void {
  if (busy) form.setAttribute("aria-busy", "true");
  else form.removeAttribute("aria-busy");
  if (button) button.disabled = busy;
}

interface UploadAnswer {
  location?: unknown;
  field?: unknown;
  message?: unknown;
  help?: unknown;
}
