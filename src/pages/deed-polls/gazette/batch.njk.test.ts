import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ForbiddenError,
  findDeedPoll,
  findGazetteReadyCases,
  findReferrals,
  GAZETTE_CHECKS,
  GazetteOutcomeUnknownError,
  GazetteRefusalError,
  gazetteReviewsCurrent,
  previewGazetteSelection,
  sendGazetteSelection,
  UnauthorizedError
} from "@hmcts/deed-poll";
import axe from "axe-core";
import { JSDOM } from "jsdom";
import nunjucks from "nunjucks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageRequest, pageResponse } from "../../../express-doubles.js";
import { addPathFilters } from "../../../path-filters.js";
import { GET, POST } from "./batch.js";

vi.mock("@hmcts/deed-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hmcts/deed-poll")>()),
  findDeedPoll: vi.fn(),
  findGazetteReadyCases: vi.fn(),
  findReferrals: vi.fn(),
  gazetteReviewsCurrent: vi.fn(),
  previewGazetteSelection: vi.fn(),
  sendGazetteSelection: vi.fn()
}));

const STARTER_VIEWS = path.join(fileURLToPath(import.meta.url), "../../../../../libs/express-govuk-starter/src");
const environment = nunjucks.configure(
  [
    path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", ".."),
    path.join(STARTER_VIEWS, "govuk-frontend/views"),
    path.join(STARTER_VIEWS, "cookies/views"),
    path.join(fileURLToPath(import.meta.url), "../../../..", "pages")
  ],
  { autoescape: true }
);
addPathFilters(environment);

const ID = "case-1";
const BATCH_ID = "00000000-0000-4000-8000-000000000001";
const RECORD = {
  id: ID,
  displayReference: "FROZEN-001",
  state: "Enroled",
  type: "Adult",
  newForename: "Ada",
  newMiddleName: "New middle",
  newSurname: "New",
  oldForename: "Former",
  oldMiddleName: "Old middle",
  oldSurname: "Name",
  gazetteWithheld: [] as string[],
  notes: [],
  witnesses: [],
  documents: []
};
const PREVIEW = {
  caseCount: 1,
  adultCount: 1,
  minorCount: 0,
  recipientEmail: "gazette@example.com",
  recipientRevision: 2,
  selectionFingerprint: "original-fingerprint",
  expiresAt: new Date("2030-01-01"),
  cases: [{ caseId: ID, referenceNumber: "FROZEN-001" }]
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findGazetteReadyCases).mockResolvedValue({ cases: [RECORD], page: 1, size: 25, total: 26, totalPages: 2 } as never);
  vi.mocked(findDeedPoll).mockResolvedValue(RECORD as never);
  vi.mocked(findReferrals).mockResolvedValue([] as never);
  vi.mocked(gazetteReviewsCurrent).mockResolvedValue(true);
  vi.mocked(previewGazetteSelection).mockResolvedValue(PREVIEW);
  vi.mocked(sendGazetteSelection).mockResolvedValue({ batchId: BATCH_ID, state: "Sent", caseCount: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function render(
  body?: Record<string, unknown>,
  locale = "en",
  sessionID = "admin-session",
  spentMs = 0,
  persona: "teamLeader" | "deliveryManager" = "teamLeader"
) {
  const req = Object.assign(pageRequest({ body, [persona]: true, accessToken: "token" }), { sessionID });
  const res = pageResponse();
  res.locals.locale = locale;
  res.locals.receivedAt = performance.now() - spentMs;
  await (body ? POST : GET)(req, res);
  if (!res.render.mock.calls.length) return { res, model: null, markup: "", journey: "" };
  const model = res.render.mock.calls[0][1];
  return { res, model, journey: model.journey as string, markup: environment.render("deed-polls/gazette/batch.njk", { ...model[locale], ...model }) };
}
async function reviewed() {
  const list = await render();
  const review = await render({ journey: list.journey, action: `review:${ID}` });
  return render({ journey: review.journey, action: "save", checks: [...GAZETTE_CHECKS] });
}
async function confirmation() {
  const list = await reviewed();
  return render({ journey: list.journey, action: "preview", caseIds: ID });
}

it("should require all five checks, preserve incomplete input and only enable selection after review", async () => {
  const list = await render();
  expect(list.markup).toMatch(/type="checkbox"[^>]*disabled/s);
  const forged = await render({ journey: list.journey, action: "preview", caseIds: ID });
  expect(forged.markup).toContain("Only applications with a completed checklist can be selected");
  expect(previewGazetteSelection).not.toHaveBeenCalled();
  const review = await render({ journey: list.journey, action: `review:${ID}` });
  expect(review.markup).toContain("Former Old middle Name");
  expect(review.markup).toContain("Ada New middle New");
  const partial = await render({ journey: review.journey, action: "save", checks: "enrolled" });
  expect(partial.markup).toContain("Complete all five checks");
  expect(partial.markup).toMatch(/value="enrolled"[^>]*checked/s);
  const complete = await render({ journey: partial.journey, action: "save", checks: [...GAZETTE_CHECKS] });
  expect(complete.model?.phase).toBe("select");
  expect(complete.markup).not.toMatch(/type="checkbox"[^>]*disabled/s);
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

it("should present the actual recipient and group counts, require explicit confirmation, and redirect to the returned status", async () => {
  const check = await confirmation();
  expect(check.markup).toContain("gazette@example.com");
  expect(check.markup).toContain("FROZEN-001");
  expect(check.markup).toContain("One email will contain download links");
  // A Team leader sends to the recipient but cannot change it: that setting is the Delivery Manager's.
  expect(check.markup).not.toContain("#gazette-recipient");
  // An unconfirmed send re-renders the same confirmation, so it shows what a Delivery Manager is given there.
  const managerCheck = await render({ journey: check.journey, action: "send" }, "en", "admin-session", 0, "deliveryManager");
  expect(managerCheck.markup).toContain("Confirm the recipient and applications before sending");
  expect(managerCheck.markup).toContain('href="/deed-polls/settings#gazette-recipient" target="_blank" rel="noopener"');
  const missing = await render({ journey: check.journey, action: "send" });
  expect(missing.markup).toContain("Confirm the recipient and applications before sending");
  expect(sendGazetteSelection).not.toHaveBeenCalled();
  const sent = await render({ journey: check.journey, action: "send", confirmed: "yes" });
  expect(sent.res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH_ID}`);
  expect(sendGazetteSelection).toHaveBeenCalledWith(
    { caseIds: [ID], recipientRevision: 2, selectionFingerprint: "original-fingerprint" },
    expect.any(String),
    { accessToken: "token" },
    { timeoutMs: expect.any(Number) }
  );
});

describe("the send's deadline, counted from the request's arrival", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.now(), toFake: ["Date", "performance"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    { spent: 0, timeoutMs: 25_000 },
    { spent: 12_000, timeoutMs: 13_000 },
    { spent: 20_000, timeoutMs: 5_000 }
  ])("should give the send what is left of the budget after $spent ms, and redirect as before", async ({ spent, timeoutMs }) => {
    const check = await confirmation();

    const sent = await render({ journey: check.journey, action: "send", confirmed: "yes" }, "en", "admin-session", spent);

    expect(vi.mocked(sendGazetteSelection).mock.calls[0][3]).toEqual({ timeoutMs });
    expect(sent.res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH_ID}`);
  });

  it("should count the time the review re-check spent", async () => {
    const check = await confirmation();
    vi.mocked(gazetteReviewsCurrent).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(9_000);
      return true;
    });

    await render({ journey: check.journey, action: "send", confirmed: "yes" }, "en", "admin-session", 3_000);

    expect(vi.mocked(sendGazetteSelection).mock.calls[0][3]).toEqual({ timeoutMs: 13_000 });
  });

  it("should send nothing when the review re-check itself spends the time down past the floor", async () => {
    const check = await confirmation();
    vi.mocked(gazetteReviewsCurrent).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(6_000);
      return true;
    });

    const late = await render({ journey: check.journey, action: "send", confirmed: "yes" }, "en", "admin-session", 15_000);

    expect(sendGazetteSelection).not.toHaveBeenCalled();
    expect(late.res.status).toHaveBeenCalledWith(503);
    expect(late.model?.errorList).toEqual([{ text: late.model?.en.notSent, href: "#confirmed" }]);
  });

  it.each(["en", "cy"])("should send nothing under the floor and re-render the %s confirm step with the same key", async (locale) => {
    const check = await confirmation();

    const late = await render({ journey: check.journey, action: "send", confirmed: "yes" }, locale, "admin-session", 21_000);

    expect(sendGazetteSelection).not.toHaveBeenCalled();
    expect(late.res.status).toHaveBeenCalledWith(503);
    expect(late.model?.phase).toBe("confirm");
    expect(late.model?.confirmation).toEqual(check.model?.confirmation);
    expect(late.model?.errorList).toEqual([{ text: late.model?.[locale].notSent, href: "#confirmed" }]);
    expect(late.markup).toContain('value="send"');
    expect(late.markup).not.toContain('value="check"');
    const resent = await render({ journey: late.journey, action: "send", confirmed: "yes" }, locale);
    expect(sendGazetteSelection).toHaveBeenCalledExactlyOnceWith(expect.anything(), check.model?.confirmation.key, expect.anything(), expect.anything());
    expect(resent.res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH_ID}`);
  });

  it.each(["en", "cy"])("should make no status check under the floor and re-render the %s recovery page with the original key and body", async (locale) => {
    const check = await confirmation();
    vi.mocked(sendGazetteSelection).mockRejectedValueOnce(new GazetteOutcomeUnknownError());
    const lost = await render({ journey: check.journey, action: "send", confirmed: "yes" });
    const original = vi.mocked(sendGazetteSelection).mock.calls[0];
    vi.mocked(sendGazetteSelection).mockClear();

    const late = await render({ journey: lost.journey, action: "check" }, locale, "admin-session", 20_500);

    expect(sendGazetteSelection).not.toHaveBeenCalled();
    expect(late.res.status).toHaveBeenCalledWith(503);
    expect(late.model?.phase).toBe("recover");
    expect(late.model?.confirmation).toEqual(lost.model?.confirmation);
    expect(late.markup).toContain(late.model?.[locale].notChecked);
    expect(late.markup).toContain('value="check"');
    expect(late.markup).not.toContain('value="send"');
    await render({ journey: late.journey, action: "check" }, locale);
    expect(vi.mocked(sendGazetteSelection).mock.calls[0].slice(0, 3)).toEqual(original.slice(0, 3));
  });
});

it("should preserve the exact payload and key after a lost response, even if data has changed or the confirmation has expired", async () => {
  const check = await confirmation();
  vi.mocked(sendGazetteSelection).mockRejectedValueOnce(new GazetteOutcomeUnknownError());
  const lost = await render({ journey: check.journey, action: "send", confirmed: "yes" });
  expect(lost.res.status).toHaveBeenCalledWith(503);
  expect(lost.markup).toContain("Check request status");
  expect(lost.markup).not.toContain('value="send"');
  expect(lost.markup).not.toContain('value="back"');
  const original = vi.mocked(sendGazetteSelection).mock.calls[0];
  vi.mocked(gazetteReviewsCurrent).mockClear().mockResolvedValue(false);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 60 * 60_000);
  try {
    await render({ journey: lost.journey, action: "check" }, "en", "admin-session", 12_000);
  } finally {
    clock.mockRestore();
  }
  expect(sendGazetteSelection).toHaveBeenLastCalledWith(original[0], original[1], original[2], { timeoutMs: expect.any(Number) });
  const timeoutMs = vi.mocked(sendGazetteSelection).mock.lastCall?.[3]?.timeoutMs;
  expect(timeoutMs).toBeGreaterThanOrEqual(5_000);
  expect(timeoutMs).toBeLessThanOrEqual(13_000);
  expect(gazetteReviewsCurrent).not.toHaveBeenCalled();
});

it("should use the same key after back navigation and a fresh preview, preventing an old form from creating a second identity", async () => {
  const check = await confirmation();
  const back = await render({ journey: check.journey, action: "back" });
  vi.mocked(previewGazetteSelection).mockResolvedValue({ ...PREVIEW, selectionFingerprint: "new-fingerprint" });
  const refreshed = await render({ journey: back.journey, action: "preview", caseIds: ID });
  expect(refreshed.model?.confirmation.key).toBe(check.model?.confirmation.key);
  expect(refreshed.model?.confirmation.selectionFingerprint).toBe("new-fingerprint");
  const other = await confirmation();
  expect(other.model?.confirmation.key).not.toBe(check.model?.confirmation.key);
});

it("should invalidate a checklist changed during review and reject stale reviews before preview or sending", async () => {
  const list = await render();
  const review = await render({ journey: list.journey, action: `review:${ID}` });
  vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, newSurname: "Changed" } as never);
  const changed = await render({ journey: review.journey, action: "save", checks: [...GAZETTE_CHECKS] });
  expect(changed.markup).toContain("has changed since it was reviewed");
  expect(changed.model?.phase).toBe("review");
  expect(changed.markup).not.toMatch(/value="signOff"[^>]*checked/s);
  const check = await confirmation();
  vi.mocked(gazetteReviewsCurrent).mockResolvedValue(false);
  const stale = await render({ journey: check.journey, action: "send", confirmed: "yes" });
  expect(stale.markup).toContain("has changed since it was reviewed");
  expect(stale.markup).not.toContain('value="send"');
  expect(sendGazetteSelection).not.toHaveBeenCalled();
  const complete = await reviewed();
  await render({ journey: complete.journey, action: "preview", caseIds: ID });
  expect(previewGazetteSelection).toHaveBeenCalledTimes(1);
});

it.each([
  "RECIPIENT_NOT_CONFIGURED",
  "RECIPIENT_CHANGED",
  "SELECTION_CHANGED",
  "CASE_NOT_READY",
  "CASE_TYPE_UNSUPPORTED",
  "CASE_RESERVED",
  "REQUEST_KEY_REUSED",
  "CONFIRMATION_EXPIRED",
  "GAZETTE_UNAVAILABLE",
  // api's resend refusals: admin has no resend page, so they take the generic sentence rather than none.
  "BATCH_NOT_SENT",
  "FILES_UNAVAILABLE",
  "RESEND_IN_PROGRESS"
] as const)("should show localised %s and never silently retry", async (code) => {
  const check = await confirmation();
  vi.mocked(sendGazetteSelection).mockRejectedValue(new GazetteRefusalError({ kind: "gazette-refusal", code, conflicts: [] }));
  const result = await render({ journey: check.journey, action: "send", confirmed: "yes" });
  expect(result.markup).not.toContain('value="send"');
  expect(result.markup).not.toContain('value="check"');
  expect(result.markup.includes('value="again"')).toBe(code !== "REQUEST_KEY_REUSED");
  expect(sendGazetteSelection).toHaveBeenCalledTimes(1);
  expect(result.markup).toContain("/deed-polls/gazette/requests");
  if (code === "BATCH_NOT_SENT" || code === "FILES_UNAVAILABLE" || code === "RESEND_IN_PROGRESS") {
    expect(result.markup).toContain("Gazette sending is unavailable");
  }
});

it("should preserve off-page selections when navigating and reviewing another application", async () => {
  const list = await reviewed();
  vi.mocked(findGazetteReadyCases).mockResolvedValue({ cases: [], page: 2, size: 25, total: 26, totalPages: 2 } as never);
  const next = await render({ journey: list.journey, action: "page:2", caseIds: ID });
  expect(next.model?.offPage).toEqual([ID]);
  expect(next.markup).toContain('name="caseIds" value="case-1"');
  expect(findGazetteReadyCases).toHaveBeenLastCalledWith({ page: 2 }, { accessToken: "token" });
});

it("should reject copied session state or a direct send without valid confirmation", async () => {
  const check = await confirmation();
  const wrongSession = await render({ journey: check.journey, action: "send", confirmed: "yes" }, "en", "other-session");
  expect(wrongSession.markup).toContain("This review form is no longer valid");
  const missing = await render({ action: "send", confirmed: "yes" });
  expect(missing.markup).not.toContain('value="send"');
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

describe("a review action naming no usable case (review finding R11)", () => {
  let paths: string[];
  let server: Server;
  const previousUrl = process.env.DEED_POLL_API_URL;

  beforeEach(async () => {
    paths = [];
    server = createServer((req, res) => {
      paths.push(req.url ?? "");
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ message: "Case not found" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    process.env.DEED_POLL_API_URL = `http://127.0.0.1:${address && typeof address === "object" ? address.port : 0}`;
  });

  // After the visit is set up, so only the action under test reaches the real domain and adapter.
  async function readCasesFromApi() {
    const actual = await vi.importActual<typeof import("@hmcts/deed-poll")>("@hmcts/deed-poll");
    vi.mocked(findDeedPoll).mockImplementation(actual.findDeedPoll);
  }

  afterEach(async () => {
    process.env.DEED_POLL_API_URL = previousUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it.each([".", ".."])("should render the invalid state and keep the visit for review:%s, asking api nothing", async (id) => {
    const list = await reviewed();
    await readCasesFromApi();

    const result = await render({ journey: list.journey, action: `review:${id}`, caseIds: ID });

    expect(paths).toEqual([]);
    expect(result.res.status).toHaveBeenCalledWith(400);
    expect(result.model?.phase).toBe("select");
    expect(result.model?.selectedCount).toBe("1 applications selected");
    expect(result.markup).toContain("This review form is no longer valid");
    expect(result.markup).not.toContain("The applications could not be checked");
    expect(console.error).not.toHaveBeenCalledWith("Gazette review or preview unavailable");
  });

  it("should render the same invalid state when api has no such case", async () => {
    const list = await render();
    await readCasesFromApi();

    const result = await render({ journey: list.journey, action: "review:case-gone" });

    expect(paths).toEqual(["/caseworker/cases/case-gone"]);
    expect(result.res.status).toHaveBeenCalledWith(400);
    expect(result.model?.phase).toBe("select");
    expect(result.markup).not.toContain("The applications could not be checked");
  });
});

it("should render Welsh checklist and confirmation copy and escape names and preview references", async () => {
  vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, oldForename: "<b>Former</b>" } as never);
  const list = await render(undefined, "cy");
  const review = await render({ journey: list.journey, action: `review:${ID}` }, "cy");
  expect(review.markup).toContain("Cwblhau rhestr wirio’r cais");
  expect(review.markup).toContain("&lt;b&gt;Former&lt;/b&gt;");
  vi.mocked(previewGazetteSelection).mockResolvedValue({ ...PREVIEW, cases: [{ caseId: ID, referenceNumber: "<script>reference</script>" }] });
  const complete = await render({ journey: review.journey, action: "save", checks: [...GAZETTE_CHECKS] }, "cy");
  const check = await render({ journey: complete.journey, action: "preview", caseIds: ID }, "cy");
  expect(check.markup).toContain("Cadarnhau ac anfon yr e-bost");
  expect(check.markup).toContain("&lt;script&gt;reference&lt;/script&gt;");
  expect(check.markup).not.toContain("<script>reference");
});

it.each([
  {
    locale: "en",
    selection: "Review applications for the Gazette",
    review: "Complete the application checklist",
    confirmation: "Check the Gazette email"
  },
  {
    locale: "cy",
    selection: "Adolygu ceisiadau ar gyfer y Gazette",
    review: "Cwblhau rhestr wirio’r cais",
    confirmation: "Gwirio e-bost y Gazette"
  }
])("should preserve headings, error targets and status throughout the $locale journey", async ({ locale, selection, review, confirmation }) => {
  const list = await render(undefined, locale);
  const empty = await render({ journey: list.journey, action: "preview" }, locale);
  const checklist = await render({ journey: list.journey, action: `review:${ID}` }, locale);
  const incomplete = await render({ journey: checklist.journey, action: "save" }, locale);
  const complete = await render({ journey: checklist.journey, action: "save", checks: [...GAZETTE_CHECKS] }, locale);
  const check = await render({ journey: complete.journey, action: "preview", caseIds: ID }, locale);
  const unconfirmed = await render({ journey: check.journey, action: "send" }, locale);
  vi.mocked(sendGazetteSelection).mockRejectedValueOnce(new GazetteOutcomeUnknownError());
  const recovery = await render({ journey: check.journey, action: "send", confirmed: "yes" }, locale);
  vi.mocked(sendGazetteSelection).mockRejectedValueOnce(new GazetteRefusalError({ kind: "gazette-refusal", code: "CASE_NOT_READY", conflicts: [] }));
  const refused = await render({ journey: recovery.journey, action: "check" }, locale);
  const invalid = await render({ action: "send" }, locale);
  vi.mocked(previewGazetteSelection).mockRejectedValueOnce(new Error("Unavailable"));
  const unavailable = await render({ journey: complete.journey, action: "preview", caseIds: ID }, locale);

  const pages = [
    { result: list, phase: "select", heading: selection, errorId: "selection", status: 200 },
    { result: empty, phase: "select", heading: selection, errorId: "selection", status: 400 },
    { result: checklist, phase: "review", heading: review, errorId: "checks", status: 200 },
    { result: incomplete, phase: "review", heading: review, errorId: "checks", status: 400 },
    { result: check, phase: "confirm", heading: confirmation, errorId: "confirmed", status: 200 },
    { result: unconfirmed, phase: "confirm", heading: confirmation, errorId: "confirmed", status: 400 },
    { result: recovery, phase: "recover", heading: confirmation, errorId: "selection", status: 503 },
    { result: refused, phase: "refused", heading: selection, errorId: "selection", status: 400 },
    { result: invalid, phase: undefined, heading: selection, errorId: "selection", status: 400 },
    { result: unavailable, phase: undefined, heading: selection, errorId: "selection", status: 503 }
  ];
  for (const { result, phase, heading, errorId, status } of pages) {
    expect(result.model).toMatchObject({ phase, title: heading, heading, errorId });
    expect(result.res.status).toHaveBeenCalledWith(status);
    expect(result.markup).toContain(`<h1 class="govuk-heading-xl">${heading}</h1>`);
    if (status === 200) expect(result.model?.errorList).toEqual([]);
    else expect(result.model?.errorList).toEqual([{ text: expect.any(String), href: `#${errorId}` }]);
  }
});

// Each extracted step must preserve the distinction between loss of access, a known refusal and an outage.
it.each(
  (["review", "save", "preview", "send"] as const).flatMap((action) =>
    (["forbidden", "unauthorized", "refused", "unavailable"] as const).map((failure) => ({ action, failure }))
  )
)("should preserve a $failure failure during $action", async ({ action, failure }) => {
  const body = await actionBody(action);
  const error =
    failure === "forbidden"
      ? new ForbiddenError("Forbidden")
      : failure === "unauthorized"
        ? new UnauthorizedError("Unauthorized")
        : failure === "refused"
          ? new GazetteRefusalError({ kind: "gazette-refusal", code: "CASE_NOT_READY", conflicts: [] })
          : new Error("Unavailable");
  vi.mocked(findDeedPoll).mockRejectedValue(error);
  vi.mocked(gazetteReviewsCurrent).mockRejectedValue(error);

  if (failure === "forbidden" || failure === "unauthorized") {
    await expect(render(body)).rejects.toBe(error);
  } else {
    const result = await render(body);
    expect(result.res.status).toHaveBeenCalledWith(failure === "refused" ? 400 : 503);
    expect(result.model?.phase).toBe(failure === "refused" ? "refused" : undefined);
    expect(result.markup).toContain(failure === "refused" ? "An application is no longer ready" : "The applications could not be checked");
  }
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

it("should retain the posted selection when preview is refused and selection is reopened", async () => {
  const list = await reviewed();
  vi.mocked(previewGazetteSelection).mockRejectedValue(new GazetteRefusalError({ kind: "gazette-refusal", code: "RECIPIENT_NOT_CONFIGURED", conflicts: [] }));

  const refused = await render({ journey: list.journey, action: "preview", caseIds: ID });
  const reopened = await render({ journey: refused.journey, action: "again" });

  expect(refused.model?.phase).toBe("refused");
  expect(reopened.model?.selectedCount).toBe("1 applications selected");
  expect(reopened.model?.cases[0].isSelected).toBe(true);
  expect(previewGazetteSelection).toHaveBeenCalledTimes(1);
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

it("should discard reviews if the application changes while preview is being obtained", async () => {
  const list = await reviewed();
  vi.mocked(gazetteReviewsCurrent).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

  const result = await render({ journey: list.journey, action: "preview", caseIds: ID });

  expect(gazetteReviewsCurrent).toHaveBeenCalledTimes(2);
  expect(previewGazetteSelection).toHaveBeenCalledTimes(1);
  expect(result.model?.phase).toBe("select");
  expect(result.model?.selectedCount).toBe("0 applications selected");
  expect(result.model?.cases[0].isReviewed).toBe(false);
  expect(result.model?.confirmation).toBeUndefined();
  expect(result.markup).toContain("has changed since it was reviewed");
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

it("should propagate a selection-render failure without classifying it as a review refusal", async () => {
  const body = await actionBody("save");
  const error = new GazetteRefusalError({ kind: "gazette-refusal", code: "CASE_NOT_READY", conflicts: [] });
  vi.mocked(findGazetteReadyCases).mockRejectedValue(error);

  await expect(render(body)).rejects.toBe(error);

  expect(console.error).not.toHaveBeenCalled();
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

it.each([
  { action: "page:2", setup: "preview" },
  { action: "preview", setup: "preview" },
  { action: "back", setup: "send" },
  { action: "save", setup: "save" }
] as const)("should propagate a rendering failure during $action without handling it twice", async ({ action, setup }) => {
  const body = { ...(await actionBody(setup)), action };
  const req = Object.assign(pageRequest({ body, teamLeader: true, accessToken: "token" }), { sessionID: "admin-session" });
  const res = pageResponse();
  const error = new GazetteRefusalError({ kind: "gazette-refusal", code: "CASE_NOT_READY", conflicts: [] });
  res.render.mockImplementationOnce(() => {
    throw error;
  });
  vi.mocked(console.error).mockClear();

  await expect(POST(req, res)).rejects.toBe(error);

  expect(res.render).toHaveBeenCalledTimes(1);
  expect(console.error).not.toHaveBeenCalled();
  expect(sendGazetteSelection).not.toHaveBeenCalled();
});

async function actionBody(action: "review" | "save" | "preview" | "send"): Promise<Record<string, unknown>> {
  if (action === "review") {
    const list = await render();
    return { journey: list.journey, action: `review:${ID}` };
  }
  if (action === "save") {
    const list = await render();
    const review = await render({ journey: list.journey, action: `review:${ID}` });
    return { journey: review.journey, action, checks: [...GAZETTE_CHECKS] };
  }
  if (action === "preview") {
    const list = await reviewed();
    return { journey: list.journey, action, caseIds: ID };
  }
  const check = await confirmation();
  return { journey: check.journey, action, confirmed: "yes" };
}

describe("the Master's direction on the review (plan docs/plans/20261201-referral-direction-warning.md)", () => {
  const DIRECTED = {
    id: "ref-1",
    state: "Decided",
    decision: "Approved",
    directionsText: "Publish the last name only.",
    changesToStandardPublication: true,
    decisionDate: new Date("2026-05-15T10:30:00Z"),
    decidedBy: "Master Wren"
  };

  it("should show the direction and the publication warning above the checklist, its links in a new tab", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, publishToLondonGazette: true } as never);
    vi.mocked(findReferrals).mockResolvedValue([DIRECTED] as never);
    const list = await render();

    const review = await render({ journey: list.journey, action: `review:${ID}` });

    expect(findReferrals).toHaveBeenCalledWith(ID, { accessToken: "token" });
    const notice = review.markup.indexOf('data-direction-notice="shown"');
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(review.markup.indexOf('name="checks"'));
    expect(review.markup).toContain("govuk-warning-text");
    expect(review.markup).toContain("Publish the last name only.");
    expect(review.markup).toContain("still set to be published in full");
    expect(review.markup).toMatch(/href="\/deed-polls\/case-1\/referrals\/ref-1" target="_blank" rel="noopener"/);
  });

  it("should draw nothing when the case has no direction", async () => {
    const list = await render();

    const review = await render({ journey: list.journey, action: `review:${ID}` });

    expect(review.markup).not.toContain("data-direction-notice");
    expect(review.markup).not.toContain("govuk-warning-text");
  });

  it("should make no referrals call on the selection list, its pages or the confirmation", async () => {
    const list = await render();
    const next = await render({ journey: list.journey, action: "page:2" });
    await confirmation();

    expect(next.model?.phase).toBe("select");
    // Only the review inside `confirmation()` reads referrals, once, for the one case it reviews.
    expect(findReferrals).toHaveBeenCalledTimes(1);
  });

  it("should still render the review with the failed-read line when the referrals read fails", async () => {
    vi.mocked(findReferrals).mockRejectedValue(new Error("deed-poll-api call failed (unavailable)"));
    const list = await render();

    const review = await render({ journey: list.journey, action: `review:${ID}` });

    expect(review.res.status).toHaveBeenCalledWith(200);
    expect(review.model?.phase).toBe("review");
    expect(review.markup).toContain("Referral directions could not be loaded");
    expect(review.markup).toContain('name="checks"');
  });

  it("should redraw the notice from the fresh record when the case changed during review", async () => {
    vi.mocked(findReferrals).mockResolvedValue([DIRECTED] as never);
    const list = await render();
    const review = await render({ journey: list.journey, action: `review:${ID}` });
    vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, newSurname: "Changed", publishToLondonGazette: true } as never);

    const changed = await render({ journey: review.journey, action: "save", checks: [...GAZETTE_CHECKS] });

    expect(changed.markup).toContain("has changed since it was reviewed");
    expect(changed.markup).toContain('data-direction-notice="shown"');
    expect(changed.markup).toContain("govuk-warning-text");
    expect(changed.markup).toContain("still set to be published in full");
  });

  it("should keep the review version and checklist behaviour, and redraw the notice on a refused save", async () => {
    vi.mocked(findReferrals).mockResolvedValue([DIRECTED] as never);
    const list = await render();
    const review = await render({ journey: list.journey, action: `review:${ID}` });

    const partial = await render({ journey: review.journey, action: "save", checks: "enrolled" });
    const complete = await render({ journey: partial.journey, action: "save", checks: [...GAZETTE_CHECKS] });

    expect(partial.markup).toContain("Complete all five checks");
    expect(partial.markup).toContain('data-direction-notice="shown"');
    expect(complete.model?.phase).toBe("select");
    expect(complete.markup).not.toMatch(/type="checkbox"[^>]*disabled/s);
    expect(complete.markup).not.toContain("data-direction-notice");
  });
});

describe("the selection list's Master-directed tag", () => {
  it("should tag only the rows api flags, beside the reference and in words, with no referrals read", async () => {
    vi.mocked(findGazetteReadyCases).mockResolvedValue({
      cases: [
        { ...RECORD, publicationChangesDirected: true },
        { ...RECORD, id: "case-2", displayReference: "SECOND", publicationChangesDirected: false }
      ],
      page: 1,
      size: 25,
      total: 2,
      totalPages: 1
    } as never);

    const list = await render();

    const rows = list.markup.split("<tr").filter((row) => row.includes("<td"));
    expect(rows[0]).toMatch(/FROZEN-001\s*<strong class="govuk-tag govuk-tag--orange">\s*Master directed changes\s*<\/strong>/);
    expect(rows[1]).not.toContain("Master directed changes");
    expect(findReferrals).not.toHaveBeenCalled();
    expect(findDeedPoll).not.toHaveBeenCalled();
  });

  it("should draw no tag when the flag is absent and have no axe violations when it is drawn", { timeout: 30_000 }, async () => {
    expect((await render()).markup).not.toContain("Master directed changes");
    vi.mocked(findGazetteReadyCases).mockResolvedValue({
      cases: [{ ...RECORD, publicationChangesDirected: true }],
      page: 1,
      size: 25,
      total: 1,
      totalPages: 1
    } as never);

    const { markup } = await render();

    const dom = new JSDOM(markup, { runScripts: "outside-only" });
    dom.window.eval(axe.source);
    const main = dom.window.document.getElementById("main-content");
    if (!main) throw new Error("no main-content");
    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
    dom.window.close();
    expect(results.violations.map((each) => each.id)).toEqual([]);
  });
});

describe("the selection list's Customised publication tag", () => {
  it("should tag only Customise rows, in words, beside the Master tag, with no extra reads", async () => {
    vi.mocked(findGazetteReadyCases).mockResolvedValue({
      cases: [
        { ...RECORD, publicationChangesDirected: true, gazettePublication: "Customise" },
        { ...RECORD, id: "case-2", displayReference: "SECOND", gazettePublication: "Publish" }
      ],
      page: 1,
      size: 25,
      total: 2,
      totalPages: 1
    } as never);

    const list = await render();

    const rows = list.markup.split("<tr").filter((row) => row.includes("<td"));
    expect(rows[0]).toMatch(/Master directed changes\s*<\/strong>\s*<strong class="govuk-tag govuk-tag--purple">\s*Customised publication\s*<\/strong>/);
    expect(rows[1]).not.toContain("Customised publication");
    expect(findReferrals).not.toHaveBeenCalled();
    expect(findDeedPoll).not.toHaveBeenCalled();
  });
});

describe("the review's Gazette sheet panel", () => {
  const review = async () => {
    const list = await render();
    return render({ journey: list.journey, action: `review:${ID}` });
  };

  it("should say everything will be published when api withholds nothing", async () => {
    const { markup } = await review();

    expect(markup).toContain('data-gazette-sheet="everything"');
    expect(markup).toContain("Everything on the sheet will be published for this case.");
  });

  it("should draw no sheet panel when the case is now set to Do not publish", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, gazettePublication: "DoNotPublish", gazetteWithheld: [] } as never);

    const { markup } = await review();

    expect(markup).not.toContain("data-gazette-sheet");
    expect(markup).not.toContain("Everything on the sheet");
  });

  it("should list what api withholds by label, for a transgender minor with no Customise", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({
      ...RECORD,
      type: "MinorTransgender",
      gazetteWithheld: ["newForename", "newMiddleName", "oldForename", "oldMiddleName"]
    } as never);

    const { markup } = await review();

    expect(markup).toContain('data-gazette-sheet="withheld"');
    expect(markup).toContain("These details will be left blank on the Gazette sheet:");
    for (const label of ["New forename", "New middle name", "Old forename", "Old middle name"]) expect(markup).toContain(`<li>${label}</li>`);
    expect(markup).not.toContain("Everything on the sheet");
  });

  it("should draw a long list in full and make no read beyond the review's own", async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({
      ...RECORD,
      gazetteWithheld: ["maritalStatus", "nationality", "applicantPostcode", "representativeName", "representativePostcode", "applicantEmail"]
    } as never);

    const { markup } = await review();

    expect((markup.match(/<li>/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(markup).toContain("<li>Marital status</li>");
    expect(findReferrals).toHaveBeenCalledTimes(1);
  });

  it("should draw no panel on the selection list", async () => {
    expect((await render()).markup).not.toContain("data-gazette-sheet");
  });

  it("should have no axe violations with the panel drawn", { timeout: 30_000 }, async () => {
    vi.mocked(findDeedPoll).mockResolvedValue({ ...RECORD, gazetteWithheld: ["newForename"] } as never);
    const { markup } = await review();
    const dom = new JSDOM(markup, { runScripts: "outside-only" });
    dom.window.eval(axe.source);
    const main = dom.window.document.getElementById("main-content");
    if (!main) throw new Error("no main-content");
    const results = await (dom.window as unknown as { axe: typeof axe }).axe.run(main, { rules: { "color-contrast": { enabled: false } } });
    dom.window.close();
    expect(results.violations.map((each) => each.id)).toEqual([]);
  });
});
