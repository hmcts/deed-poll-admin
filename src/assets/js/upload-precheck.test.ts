import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UPLOAD_CONTENT_ACTIVE_PDF } from "../../../libs/deed-poll/src/documents/upload-policy.js";
import { initUploadPrecheck } from "./upload-precheck.js";

const FALLBACK = "The file could not be uploaded. Try again. If it is a PDF or Word document, it may contain scripts, macros or attached files";
const TITLE = "There is a problem";
const SERVICE_PROBLEM = "The file could not be uploaded because of a problem with the service. Try again later.";
/** What every answer admin sends carries (src/admin-response-marker.ts); a hop's own page does not. */
const ADMIN = { "x-deed-poll-admin": "1" };

/** What document-upload.njk renders, cut down to the parts the script touches. */
const FORM = `<div class="govuk-grid-column-two-thirds">
  <h1 class="govuk-heading-xl">Upload a document</h1>
  <form method="post" action="/deed-polls/case-1/documents/upload" enctype="multipart/form-data" novalidate
    data-module="app-upload-precheck" data-error-summary-title="${TITLE}" data-gateway-fallback="${FALLBACK}"
    data-service-problem="${SERVICE_PROBLEM}" data-too-many-requests="You have made too many requests"
    data-try-again-in-one-minute="Try again in 1 minute." data-try-again-in-minutes="Try again in {minutes} minutes."
    data-try-again-later="Try again later.">
    <div class="govuk-form-group">
      <label class="govuk-label" for="file">Choose a file</label>
      <div id="file-hint" class="govuk-hint">PDF, JPG, PNG, TIFF or Word (.docx), up to 25MB.</div>
      <input class="govuk-file-upload" id="file" name="file" type="file" aria-describedby="file-hint">
      <p class="govuk-body" id="file-resave-help" data-upload-resave-help hidden>Ask the applicant for a copy without them if you can.</p>
    </div>
    <div class="govuk-form-group">
      <select class="govuk-select" id="documentTypeId" name="documentTypeId"><option value="t1" selected>Passport</option></select>
    </div>
    <button type="submit" class="govuk-button">Upload</button>
  </form>
</div>`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("initUploadPrecheck", () => {
  it("should do nothing on a page with no upload form", () => {
    // Arrange
    const { document, fetch } = page("<form><input type='file'></form>");

    // Act
    initUploadPrecheck();
    document.querySelector("form")?.dispatchEvent(new document.defaultView!.Event("submit", { cancelable: true }));

    // Assert
    expect(fetch).not.toHaveBeenCalled();
  });

  it("should refuse a PDF with scripts in the browser, never send it, and show the summary, error and help", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    choose(document, pdf("/OpenAction << /S /JS >>"));
    initUploadPrecheck();

    // Act
    const submitted = submit(document);

    // Assert
    expect(submitted.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(document.querySelector(".govuk-error-summary")).not.toBeNull());
    expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector(".govuk-error-summary__title")?.textContent).toBe(TITLE);
    expect(document.querySelector(".govuk-error-summary__list a")?.getAttribute("href")).toBe("#file");
    expect(document.getElementById("file-error")?.textContent).toContain(UPLOAD_CONTENT_ACTIVE_PDF);
    expect(document.getElementById("file")?.getAttribute("aria-describedby")).toBe("file-hint file-error");
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(false);
    expect(document.activeElement).toBe(document.querySelector(".govuk-error-summary"));
  });

  it("should send a clean file in the background, asking for JSON and not following redirects", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    fetch.mockResolvedValue(json(200, { location: "/deed-polls/case-1#documents" }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const [url, init] = fetch.mock.calls[0];
    expect(url).toContain("/deed-polls/case-1/documents/upload");
    expect(init).toMatchObject({ method: "POST", redirect: "manual", headers: { Accept: "application/json" } });
    expect(init.body).toBeInstanceOf(document.defaultView!.FormData);
  });

  it("should go to the documents tab api's success names", async () => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockResolvedValue(json(200, { location: "/deed-polls/case-1#documents" }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(location.assign).toHaveBeenCalledWith("/deed-polls/case-1#documents"));
  });

  it.each(["//elsewhere.test/x", "/\\elsewhere.test/x", "https://elsewhere.test/x"])("should never navigate to %s, which is not this site", async (target) => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockResolvedValue(json(200, { location: target }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(SERVICE_PROBLEM));
    expect(location.assign).not.toHaveBeenCalled();
  });

  it("should draw a 400's error on its field, with the help only when the answer asks for it", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    fetch.mockResolvedValueOnce(json(400, { field: "documentTypeId", message: "Select a document type from the list" }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("documentTypeId-error")?.textContent).toContain("Select a document type from the list"));
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(true);
    expect(document.querySelector(".govuk-error-summary__list a")?.getAttribute("href")).toBe("#documentTypeId");

    // Act: api refuses active content the browser could not see, asking for the help
    fetch.mockResolvedValueOnce(json(400, { field: "file", message: UPLOAD_CONTENT_ACTIVE_PDF, help: "resave" }));
    submit(document);

    // Assert: the earlier error is replaced, not added to
    await vi.waitFor(() => expect(document.getElementById("file-error")).not.toBeNull());
    expect(document.getElementById("documentTypeId-error")).toBeNull();
    expect(document.querySelectorAll(".govuk-error-summary")).toHaveLength(1);
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(false);
  });

  it("should reload when the session has ended and sign-in redirects", async () => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockResolvedValue({ type: "opaqueredirect", status: 0, headers: new Headers() } as Response);
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(location.reload).toHaveBeenCalledOnce());
  });

  it.each([
    [
      "a 502 page from in front of admin",
      () => Promise.resolve(new Response("<html>Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } }))
    ],
    ["no connection at all", () => Promise.reject(new TypeError("Failed to fetch"))]
  ])("should show the fallback and the help on the form for %s, staying on the page", async (_label, answer) => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockImplementation(answer);
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(FALLBACK));
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(false);
    expect(location.assign).not.toHaveBeenCalled();
    expect(document.querySelector("h1")?.textContent).toBe("Upload a document");
  });

  it("should treat a page from in front of admin as the gateway failure whatever its status, such as a WAF's 403", async () => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockResolvedValue(new Response("<html><body><h1>Request blocked</h1></body></html>", { status: 403, headers: { "content-type": "text/html" } }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(FALLBACK));
    expect(document.body.textContent).not.toContain("Request blocked");
    expect(location.reload).not.toHaveBeenCalled();
  });

  it.each([
    ["120", "You have made too many requests. Try again in 2 minutes."],
    ["30", "You have made too many requests. Try again in 1 minute."],
    [null, "You have made too many requests. Try again later."]
  ])("should say admin's own 429 on the form, waiting for Retry-After %s, with no hint about the file", async (retryAfter, sentence) => {
    // Arrange
    const { document, fetch } = page(FORM);
    const headers: Record<string, string> = { ...ADMIN, "content-type": "text/html" };
    if (retryAfter !== null) headers["retry-after"] = retryAfter;
    fetch.mockResolvedValue(new Response("<html>429</html>", { status: 429, headers }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(sentence));
    expect(document.body.textContent).not.toContain(FALLBACK);
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(true);
  });

  it("should call admin's own 5xx an outage, not a problem with the file", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    fetch.mockResolvedValue(new Response("<html>Sorry</html>", { status: 500, headers: { ...ADMIN, "content-type": "text/html" } }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(SERVICE_PROBLEM));
    expect(document.body.textContent).not.toContain(FALLBACK);
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(true);
  });

  it.each([403, 404])("should reload for admin's own %s page, so it shows as a navigation with its scripts", async (status) => {
    // Arrange
    const { document, fetch, location } = page(FORM);
    fetch.mockResolvedValue(new Response("<html>Page not found</html>", { status, headers: { ...ADMIN, "content-type": "text/html" } }));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(location.reload).toHaveBeenCalledOnce());
    expect(document.body.textContent).not.toContain("Page not found");
  });

  it("should disable the button and mark the form busy while sending, and restore both after", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    let answer: (response: Response) => void = () => {};
    fetch.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();
    const button = document.querySelector("button") as HTMLButtonElement;
    const form = document.querySelector("form") as HTMLFormElement;

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(button.disabled).toBe(true);
    expect(form.getAttribute("aria-busy")).toBe("true");
    answer(json(400, { field: "file", message: "Select a file to upload" }));
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(form.hasAttribute("aria-busy")).toBe(false);
  });

  it("should refuse a file over the limit on its size, without reading it", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    const arrayBuffer = vi.fn();
    choose(document, { name: "big.pdf", type: "application/pdf", size: 25 * 1024 * 1024 + 1, arrayBuffer });
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")).not.toBeNull());
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>("[data-upload-resave-help]")?.hidden).toBe(true);
  });
});

describe("when something goes wrong in the browser", () => {
  it("should post the form the plain way when the file cannot be read", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    choose(document, { name: "moved.pdf", type: "application/pdf", size: 10, arrayBuffer: () => Promise.reject(new Error("NotReadableError")) });
    const form = document.querySelector("form") as HTMLFormElement;
    const plainPost = vi.spyOn(form, "submit").mockImplementation(() => {});
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(plainPost).toHaveBeenCalledOnce());
    expect(fetch).not.toHaveBeenCalled();
  });

  it("should show the fallback when an answer's body cannot be read", async () => {
    // Arrange
    const { document, fetch } = page(FORM);
    fetch.mockResolvedValue({
      type: "basic",
      status: 200,
      headers: new Headers({ ...ADMIN, "content-type": "application/json" }),
      json: () => Promise.reject(new TypeError("network error"))
    } as unknown as Response);
    choose(document, pdf("/Type /Catalog"));
    initUploadPrecheck();

    // Act
    submit(document);

    // Assert
    await vi.waitFor(() => expect(document.getElementById("file-error")?.textContent).toContain(SERVICE_PROBLEM));
    expect((document.querySelector("button") as HTMLButtonElement).disabled).toBe(false);
  });
});

function page(body: string) {
  const { window } = new JSDOM(`<!doctype html><body>${body}</body>`, { url: "https://admin.test/deed-polls/case-1/documents/upload" });
  const fetch = vi.fn();
  const location = { assign: vi.fn(), reload: vi.fn(), href: window.location.href, origin: window.location.origin };
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("FormData", window.FormData);
  vi.stubGlobal("HTMLInputElement", window.HTMLInputElement);
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", location);
  return { document: window.document, fetch, location };
}

/** A chosen file, as far as the script reads one: browsers never let a page set an input's files itself. */
function choose(document: Document, file: { name: string; type: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }): void {
  Object.defineProperty(document.getElementById("file"), "files", { value: [file] });
}

function pdf(body: string) {
  const bytes = new TextEncoder().encode(`%PDF-1.7\n1 0 obj << ${body} >> endobj\n%%EOF`);
  return { name: "evidence.pdf", type: "application/pdf", size: bytes.length, arrayBuffer: async () => bytes.buffer };
}

function submit(document: Document): Event {
  const event = new document.defaultView!.Event("submit", { cancelable: true });
  document.querySelector("form")?.dispatchEvent(event);
  return event;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...ADMIN, "content-type": "application/json" } });
}
