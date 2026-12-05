import { getGazetteResendRecipient, getGazetteResends, resendGazetteNotice } from "@hmcts/deed-poll-api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, NotFoundError, TooManyRequestsError, UnauthorizedError } from "../errors.js";
import { GazetteOutcomeUnknownError, GazetteRefusalError } from "./errors.js";
import { findGazetteResendRecipient, findGazetteResends, submitGazetteResend } from "./service.js";

vi.mock("@hmcts/deed-poll-api-client", async (original) => ({
  ...(await original<typeof import("@hmcts/deed-poll-api-client")>()),
  getGazetteResendRecipient: vi.fn(),
  getGazetteResends: vi.fn(),
  resendGazetteNotice: vi.fn()
}));

const BATCH = "00000000-0000-4000-8000-000000000001";
const CALLER = { accessToken: "leader-token" };
const RESEND = {
  resendId: "00000000-0000-4000-8000-000000000009",
  state: "Sent" as const,
  submittedAt: new Date("2026-12-04T09:00:00Z"),
  submittedBy: "Team Leader",
  recipientEmail: "gazette@example.com"
};

beforeEach(() => vi.clearAllMocks());

describe("findGazetteResends", () => {
  it("should read the batch's resends under its own id", async () => {
    vi.mocked(getGazetteResends).mockResolvedValue({ ok: true, data: { resends: [RESEND] } });

    const result = await findGazetteResends(BATCH, CALLER);

    expect(result).toEqual({ resends: [RESEND] });
    expect(getGazetteResends).toHaveBeenCalledWith(BATCH, expect.objectContaining(CALLER));
  });

  it("should throw NotFoundError when api answers 404", async () => {
    vi.mocked(getGazetteResends).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });

    await expect(findGazetteResends(BATCH, CALLER)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("findGazetteResendRecipient", () => {
  it("should read the recipient under the batch, and never the settings", async () => {
    vi.mocked(getGazetteResendRecipient).mockResolvedValue({ ok: true, data: { recipientEmail: "gazette@example.com", recipientRevision: 4 } });

    const result = await findGazetteResendRecipient(BATCH, CALLER);

    expect(result).toEqual({ recipientEmail: "gazette@example.com", recipientRevision: 4 });
    expect(getGazetteResendRecipient).toHaveBeenCalledWith(BATCH, expect.objectContaining(CALLER));
  });

  it("should throw NotFoundError when api answers 404 and ForbiddenError for 403", async () => {
    vi.mocked(getGazetteResendRecipient).mockResolvedValueOnce({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
    vi.mocked(getGazetteResendRecipient).mockResolvedValueOnce({ ok: false, error: { kind: "forbidden", status: 403, message: "no" } });

    await expect(findGazetteResendRecipient(BATCH, CALLER)).rejects.toBeInstanceOf(NotFoundError);
    await expect(findGazetteResendRecipient(BATCH, CALLER)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("submitGazetteResend", () => {
  it("should forward the batch, the reviewed revision and the key minted at render, and no attribution", async () => {
    vi.mocked(resendGazetteNotice).mockResolvedValue({ ok: true, data: RESEND });

    const result = await submitGazetteResend(BATCH, { recipientRevision: 3 }, "original-key", CALLER);

    expect(result).toBe(RESEND);
    expect(resendGazetteNotice).toHaveBeenCalledExactlyOnceWith(BATCH, { recipientRevision: 3 }, "original-key", expect.objectContaining(CALLER));
  });

  it("should pass the time left to the adapter", async () => {
    vi.mocked(resendGazetteNotice).mockResolvedValue({ ok: true, data: RESEND });

    await submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER, { timeoutMs: 9_000 });

    expect(vi.mocked(resendGazetteNotice).mock.calls[0][3].timeoutMs).toBe(9_000);
  });

  it("should throw GazetteRefusalError carrying the published code for a refusal", async () => {
    const error = { kind: "gazette-refusal" as const, code: "FILES_UNAVAILABLE" as const, conflicts: [] };
    vi.mocked(resendGazetteNotice).mockResolvedValue({ ok: false, error });

    const thrown = await submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER).catch((caught: unknown) => caught);

    expect(thrown).toBeInstanceOf(GazetteRefusalError);
    expect((thrown as GazetteRefusalError).refusal.code).toBe("FILES_UNAVAILABLE");
  });

  it("should throw TooManyRequestsError, not an unknown outcome, for a 429", async () => {
    vi.mocked(resendGazetteNotice).mockResolvedValue({ ok: false, error: { kind: "rate-limited", status: 429, message: "slow", retryAfterSeconds: 12 } });

    const thrown = await submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER).catch((caught: unknown) => caught);

    expect(thrown).toBeInstanceOf(TooManyRequestsError);
    expect((thrown as TooManyRequestsError).retryAfterSeconds).toBe(12);
  });

  it("should map 401 and 403 to their domain errors", async () => {
    vi.mocked(resendGazetteNotice).mockResolvedValueOnce({ ok: false, error: { kind: "unauthorized", status: 401, message: "x" } });
    vi.mocked(resendGazetteNotice).mockResolvedValueOnce({ ok: false, error: { kind: "forbidden", status: 403, message: "x" } });

    await expect(submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each([
    { kind: "timeout" as const, status: undefined },
    { kind: "unavailable" as const, status: undefined },
    { kind: "server" as const, status: 500 },
    { kind: "contract" as const, status: 202 }
  ])("should treat a $kind failure as an unknown outcome and carry none of api's prose", async ({ kind, status }) => {
    vi.mocked(resendGazetteNotice).mockResolvedValue({ ok: false, error: { kind, status, message: "recipient secret@example.com" } as never });

    const thrown = await submitGazetteResend(BATCH, { recipientRevision: 3 }, "key", CALLER).catch((caught: unknown) => caught);

    expect(thrown).toBeInstanceOf(GazetteOutcomeUnknownError);
    expect((thrown as Error).message).not.toContain("secret");
  });
});
