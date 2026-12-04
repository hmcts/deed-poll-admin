import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ForbiddenError,
  findGazetteResendRecipient,
  findGazetteStatus,
  GazetteOutcomeUnknownError,
  GazetteRefusalError,
  NotFoundError,
  submitGazetteResend,
  TooManyRequestsError,
  UnauthorizedError
} from "@hmcts/deed-poll";
import nunjucks from "nunjucks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pageRequest, pageResponse } from "../../../../../express-doubles.js";
import { addPathFilters } from "../../../../../path-filters.js";
import { GET, POST } from "./resend.js";

vi.mock("@hmcts/deed-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hmcts/deed-poll")>()),
  findGazetteStatus: vi.fn(),
  findGazetteResendRecipient: vi.fn(),
  submitGazetteResend: vi.fn()
}));

const STARTER_VIEWS = path.join(fileURLToPath(import.meta.url), "../../../../../../../libs/express-govuk-starter/src");
const environment = nunjucks.configure(
  [
    path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", ".."),
    path.join(STARTER_VIEWS, "govuk-frontend/views"),
    path.join(STARTER_VIEWS, "cookies/views"),
    path.join(fileURLToPath(import.meta.url), "../../../../../..", "pages")
  ],
  { autoescape: true }
);
addPathFilters(environment);

const BATCH = "00000000-0000-4000-8000-000000000001";
const KEPT = new Date(Date.now() + 86_400_000);
const STATUS = {
  batchId: BATCH,
  state: "Sent",
  caseCount: 3,
  adultCount: 2,
  minorCount: 1,
  sentAt: new Date("2026-12-01T10:00:00Z"),
  filesAvailableUntil: KEPT
};
const RECIPIENT = { recipientEmail: "gazette@example.com", recipientRevision: 4 };
const RESEND = { resendId: "r1", state: "Sent", submittedAt: new Date(), submittedBy: "A", recipientEmail: "gazette@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findGazetteStatus).mockResolvedValue(STATUS as never);
  vi.mocked(findGazetteResendRecipient).mockResolvedValue(RECIPIENT as never);
  vi.mocked(submitGazetteResend).mockResolvedValue(RESEND as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function call(body?: Record<string, unknown>, sessionID = "admin-session", spentMs = 0) {
  const req = Object.assign(pageRequest({ params: { batchId: BATCH }, body, teamLeader: true, accessToken: "token" }), { sessionID });
  const res = pageResponse();
  res.locals.locale = "en";
  res.locals.receivedAt = performance.now() - spentMs;
  await (body ? POST : GET)(req, res);
  const model = res.render.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
  const markup = model ? environment.render("deed-polls/gazette/requests/[batchId]/resend.njk", { ...(model.en as object), ...model }) : "";
  return { res, model, markup, journey: model?.journey as string };
}

describe("resend confirmation", () => {
  it("should show the batch and the saved recipient, and mint the key at render", async () => {
    const page = await call();

    expect(page.res.status).toHaveBeenCalledWith(200);
    expect(page.markup).toContain("gazette@example.com");
    expect(page.markup).toContain("This is the Gazette recipient saved now");
    expect(page.markup).toMatch(/Number of applications[\s\S]{0,200}?>\s*3\s*</);
    expect(findGazetteResendRecipient).toHaveBeenCalled();
    expect(submitGazetteResend).not.toHaveBeenCalled();
  });

  it("should send the key and revision the person saw, only when confirmed, and redirect with the resend's status", async () => {
    const page = await call();
    const unconfirmed = await call({ journey: page.journey, action: "send" });
    expect(unconfirmed.markup).toContain("Confirm the recipient before sending");
    expect(submitGazetteResend).not.toHaveBeenCalled();

    const sent = await call({ journey: page.journey, action: "send", confirmed: "yes" });
    expect(sent.res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH}?resent=Sent`);
    const [batchId, input, key] = vi.mocked(submitGazetteResend).mock.calls[0];
    expect([batchId, input]).toEqual([BATCH, { recipientRevision: 4 }]);

    await call({ journey: page.journey, action: "send", confirmed: "yes" });
    expect(vi.mocked(submitGazetteResend).mock.calls[1][2]).toBe(key);
  });

  it.each(["Uncertain", "NotSent"])("should say nothing is resendable for a %s batch and offer no form", async (state) => {
    vi.mocked(findGazetteStatus).mockResolvedValue({ ...STATUS, state } as never);
    const page = await call();

    expect(page.res.status).toHaveBeenCalledWith(409);
    expect(page.markup).toContain("not a sent request");
    expect(page.markup).not.toContain('name="journey"');
  });

  it("should say the spreadsheets are gone, or that no recipient is saved, without a form", async () => {
    vi.mocked(findGazetteStatus).mockResolvedValue({ ...STATUS, filesAvailableUntil: new Date(Date.now() - 1000) } as never);
    expect((await call()).markup).toContain("no longer kept");
    vi.mocked(findGazetteStatus).mockResolvedValue(STATUS as never);
    vi.mocked(findGazetteResendRecipient).mockResolvedValue({ recipientEmail: null, recipientRevision: 1 } as never);
    const none = await call();
    expect(none.markup).toContain("No Gazette recipient is saved");
    expect(none.markup).not.toContain('<form method="post" action="/deed-polls/gazette/requests');
  });

  it("should render a failed read as unavailable, and let not-found and unauthorised through", async () => {
    vi.mocked(findGazetteStatus).mockRejectedValue(new Error("down"));
    const page = await call();
    expect(page.res.status).toHaveBeenCalledWith(503);
    expect(page.markup).toContain("could not be checked");
    vi.mocked(findGazetteStatus).mockRejectedValue(new NotFoundError("x"));
    await expect(call()).rejects.toBeInstanceOf(NotFoundError);
  });

  it("should refuse a forged, foreign-session or other-batch confirmation before anything is sent", async () => {
    const page = await call();
    for (const body of [{ journey: "forged", action: "send", confirmed: "yes" }, { action: "send" }]) {
      const result = await call(body);
      expect(result.res.status).toHaveBeenCalledWith(400);
    }
    const otherSession = await call({ journey: page.journey, action: "send", confirmed: "yes" }, "other-session");
    expect(otherSession.res.status).toHaveBeenCalledWith(400);
    expect(submitGazetteResend).not.toHaveBeenCalled();
  });
});

describe("resend outcomes", () => {
  const refusal = (code: string) => new GazetteRefusalError({ kind: "gazette-refusal", code, conflicts: [] } as never);
  async function confirmed() {
    const page = await call();
    return { journey: page.journey, action: "send", confirmed: "yes" };
  }

  it("should redraw a changed recipient from a fresh read with a new key and send nothing more", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(refusal("RECIPIENT_CHANGED"));
    vi.mocked(findGazetteResendRecipient).mockResolvedValue({ recipientEmail: "new@example.com", recipientRevision: 5 } as never);

    const page = await call(body);

    expect(page.res.status).toHaveBeenCalledWith(409);
    expect(page.markup).toContain("new@example.com");
    expect(page.markup).toContain("The recipient changed");
    expect(submitGazetteResend).toHaveBeenCalledTimes(1);
    vi.mocked(submitGazetteResend).mockResolvedValue(RESEND as never);
    const first = vi.mocked(submitGazetteResend).mock.calls[0][2];
    await call({ journey: page.journey, action: "send", confirmed: "yes" });
    const second = vi.mocked(submitGazetteResend).mock.calls[1];
    expect(second[1]).toEqual({ recipientRevision: 5 });
    expect(second[2]).not.toBe(first);
  });

  it("should stop with no form when the changed recipient has been cleared", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(refusal("RECIPIENT_CHANGED"));
    vi.mocked(findGazetteResendRecipient).mockResolvedValue({ recipientEmail: null, recipientRevision: 5 } as never);

    const page = await call(body);

    expect(page.res.status).toHaveBeenCalledWith(409);
    expect(page.markup).not.toContain('name="journey"');
  });

  it("should say the service is unavailable with a 503 when the changed recipient cannot be re-read", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(refusal("RECIPIENT_CHANGED"));
    vi.mocked(findGazetteResendRecipient).mockRejectedValue(new Error("down"));

    const page = await call(body);

    expect(page.res.status).toHaveBeenCalledWith(503);
    expect(page.markup).not.toContain('name="journey"');
  });

  it("should answer 503 for GAZETTE_UNAVAILABLE and 409 for the other stopped refusals", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(refusal("GAZETTE_UNAVAILABLE"));
    expect((await call(body)).res.status).toHaveBeenCalledWith(503);

    vi.mocked(submitGazetteResend).mockRejectedValue(refusal("FILES_UNAVAILABLE"));
    expect((await call(body)).res.status).toHaveBeenCalledWith(409);
  });

  it.each([
    ["FILES_UNAVAILABLE", "no longer kept"],
    ["BATCH_NOT_SENT", "not a sent request"],
    ["RESEND_IN_PROGRESS", "already in progress"],
    ["GAZETTE_UNAVAILABLE", "not available now"],
    ["REQUEST_KEY_REUSED", "already been used"],
    ["SELECTION_CHANGED", "could not be resent"]
  ])("should stop on %s with its own sentence, a way back and no form", async (code, sentence) => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(refusal(code));

    const page = await call(body);

    expect(page.markup).toContain(sentence);
    expect(page.markup).toContain(`href="/deed-polls/gazette/requests/${BATCH}"`);
    expect(page.markup).not.toContain('name="journey"');
  });

  it("should keep the same journey for a 429 and name no new key", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(new TooManyRequestsError("slow", 30));

    const page = await call(body);

    expect(page.res.status).toHaveBeenCalledWith(429);
    expect(page.res.setHeader).toHaveBeenCalledWith("Retry-After", "30");
    expect(page.markup).toContain("Too many requests");
    expect(page.markup).toContain('value="send"');
  });

  it("should show Not recorded for the first-sent date when the batch has no sentAt, even with a submittedAt", async () => {
    vi.mocked(findGazetteStatus).mockResolvedValue({ ...STATUS, sentAt: null, submittedAt: new Date("2026-11-30T09:00:00Z") } as never);

    const page = await call();

    expect(page.markup).toContain("Not recorded");
    expect(page.markup).not.toContain("30 November");
  });

  it("should offer only Check this resend when a sealed journey is refused with a 429", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(new GazetteOutcomeUnknownError());
    const unknown = await call(body);
    vi.mocked(submitGazetteResend).mockRejectedValue(new TooManyRequestsError("slow", 30));

    const page = await call({ journey: unknown.journey, action: "check" });

    expect(page.res.status).toHaveBeenCalledWith(429);
    expect(page.res.setHeader).toHaveBeenCalledWith("Retry-After", "30");
    expect(page.markup).toContain("press Check this resend again");
    expect(page.markup).toContain('value="check"');
    expect(page.markup).not.toContain('value="send"');
    expect(page.markup).not.toContain("Resend email");
  });

  it("should say a 403 in its own sentence and let a 401 through", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(new ForbiddenError("no"));
    expect((await call(body)).markup).toContain("do not have access");
    vi.mocked(submitGazetteResend).mockRejectedValue(new UnauthorizedError("no"));
    await expect(call(body)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("should offer only Check this resend after an unknown outcome, and replay the same key and body", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockRejectedValue(new GazetteOutcomeUnknownError());

    const unknown = await call(body);

    expect(unknown.res.status).toHaveBeenCalledWith(503);
    expect(unknown.markup).toContain('value="check"');
    expect(unknown.markup).not.toContain('value="send"');
    expect(findGazetteStatus).toHaveBeenCalledTimes(1);
    vi.mocked(submitGazetteResend).mockResolvedValue(RESEND as never);

    const checked = await call({ journey: unknown.journey, action: "check" });

    expect(checked.res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH}?resent=Sent`);
    const [first, second] = vi.mocked(submitGazetteResend).mock.calls;
    expect(second.slice(0, 3)).toEqual(first.slice(0, 3));
    // A sealed journey is never sent as a fresh confirmation, and an unsealed one is never "checked".
    const forged = await call({ journey: unknown.journey, action: "send", confirmed: "yes" });
    expect(forged.res.status).toHaveBeenCalledWith(400);
    expect((await call({ journey: body.journey, action: "check" })).res.status).toHaveBeenCalledWith(400);
  });

  it("should send nothing and keep the journey when too little of the request's time is left", async () => {
    const body = await confirmed();

    const late = await call(body, "admin-session", 24_000);

    expect(late.res.status).toHaveBeenCalledWith(503);
    expect(late.markup).toContain("not enough time");
    expect(submitGazetteResend).not.toHaveBeenCalled();
  });

  it("should report a resend that is still running by its own status", async () => {
    const body = await confirmed();
    vi.mocked(submitGazetteResend).mockResolvedValue({ ...RESEND, state: "Sending" } as never);

    expect((await call(body)).res.redirect).toHaveBeenCalledWith(303, `/deed-polls/gazette/requests/${BATCH}?resent=Sending`);
  });
});
