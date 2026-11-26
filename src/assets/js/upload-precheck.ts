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
 * help?}`. A 5xx with no such answer, or no connection at all, puts this service's sentence on the file field
 * instead: on 2026-11-19 a PDF with scripts was reset by the hub firewall and the caseworker saw a generic 502. An
 * answer from admin that is not JSON (its 429, 403 or 404 pages) is shown as a plain post would show it.
 *
 * With no script the form posts as it always did. Nothing about the file is logged.
 */
import { checkUploadContent } from "../../../libs/deed-poll/src/documents/upload-content-check.js";
import { MAX_UPLOAD_BYTES } from "../../../libs/deed-poll/src/documents/upload-policy.js";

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
    const file = form.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0];
    if (file) {
      // A file over the limit is refused on its size alone, without reading 25 MB into memory.
      const bytes = file.size > MAX_UPLOAD_BYTES ? new Uint8Array() : new Uint8Array(await file.arrayBuffer());
      const refused = await checkUploadContent(bytes, file.type, file.size);
      if (refused) {
        showError(form, refused.field, refused.message, refused.help === "resave");
        return;
      }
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
  if (response.type === "opaqueredirect") {
    // The session has gone and sign-in wants a navigation; the file has to be chosen again, as browsers never keep it.
    location.reload();
    return true;
  }
  if (response.status >= 500) {
    showGatewayFallback(form);
    return false;
  }
  if ((response.headers.get("content-type") ?? "").includes("application/json")) {
    const answer = (await response.json().catch(() => null)) as UploadAnswer | null;
    if (response.status === 200 && typeof answer?.location === "string" && answer.location.startsWith("/") && !answer.location.startsWith("//")) {
      location.assign(answer.location);
      return true;
    }
    if (response.status === 400 && typeof answer?.field === "string" && typeof answer.message === "string") {
      showError(form, answer.field, answer.message, answer.help === "resave");
      return false;
    }
    showGatewayFallback(form);
    return false;
  }
  // Admin's own page (its 429, a 403, a 404): what a plain post would have shown, since it already says what is wrong.
  const html = await response.text();
  document.open();
  document.write(html);
  document.close();
  return true;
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
