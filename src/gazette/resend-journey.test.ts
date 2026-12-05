import { afterEach, expect, it, vi } from "vitest";
import { pageRequest } from "../express-doubles.js";
import { newGazetteResendJourney, openGazetteResendJourney, sealGazetteResendJourney } from "./resend-journey.js";

const BATCH = "00000000-0000-4000-8000-000000000001";
const request = (sessionID = "session-a", body: unknown = {}) => Object.assign(pageRequest({ body }), { sessionID });
const journey = () =>
  newGazetteResendJourney({ batchId: BATCH, recipientRevision: 3, recipientEmail: "g@example.com", sentAt: null, caseCount: 2, adultCount: 1, minorCount: 1 });

afterEach(() => vi.useRealTimers());

it("should open only for the session and the batch it was sealed for", async () => {
  const sealed = journey();
  const token = await sealGazetteResendJourney(request(), sealed);

  expect(await openGazetteResendJourney(request("session-a", { journey: token }), BATCH)).toEqual(sealed);
  expect(await openGazetteResendJourney(request("session-b", { journey: token }), BATCH)).toBeNull();
  expect(await openGazetteResendJourney(request("session-a", { journey: token }), "other-batch")).toBeNull();
});

it("should refuse a tampered key or revision and malformed tokens", async () => {
  const token = await sealGazetteResendJourney(request(), journey());
  const [payload, mac] = token.split(".");
  const altered = { ...JSON.parse(Buffer.from(payload, "base64url").toString()), recipientRevision: 99 };
  const forged = `${Buffer.from(JSON.stringify(altered)).toString("base64url")}.${mac}`;

  for (const invalid of [forged, undefined, [], "bad", `${payload}.x`, `${token}.extra`, "x".repeat(5_001)]) {
    expect(await openGazetteResendJourney(request("session-a", { journey: invalid }), BATCH)).toBeNull();
  }
});

it("should mint a different key for each confirmation and report an old one as expired", async () => {
  expect(journey().key).not.toBe(journey().key);
  const token = await sealGazetteResendJourney(request(), journey());
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 8 * 60 * 60_000 + 1000);

  expect(await openGazetteResendJourney(request("session-a", { journey: token }), BATCH)).toBe("expired");
});
