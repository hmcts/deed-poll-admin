import { currentUser, DEED_POLL_STATE_LABEL, type DeedPollState } from "@hmcts/deed-poll";
import { describe, expect, it } from "vitest";
import { GUIDES } from "./content/index.js";
import { nextStepSlug, nextStepView } from "./next-step.js";

const CASEWORKER = currentUser({ staff: true, judicial: false, capabilities: [] });
const JUDGE = currentUser({ staff: false, judicial: true, capabilities: [] });
const NO_ACCESS = currentUser({ staff: false, judicial: false, capabilities: [] });
const WAITING_SINCE = new Date("2026-11-20T10:00:00Z");

/** Every state, with no referral and no confirmation pending: the state alone decides. */
const BY_STATE: [DeedPollState, string | null][] = [
  ["Received", "checking-a-new-application"],
  ["AwaitingFurtherDocs", "asking-for-missing-documents"],
  ["ReadyForMaster", "raising-a-referral"],
  ["ReferredToMaster", "when-the-master-has-given-a-direction"],
  ["AwaitingSignature", "asking-the-applicant-to-sign"],
  ["AwaitingEnrolment", "enrolling-an-application"],
  ["Enroled", null],
  ["Returned", "returning-an-application"]
];

describe("guidance/next-step", () => {
  describe("nextStepSlug", () => {
    it("should cover every one of the eight case states", () => {
      expect(BY_STATE.map(([state]) => state).sort()).toEqual(Object.keys(DEED_POLL_STATE_LABEL).sort());
    });

    it.each(BY_STATE)("should map %s with no live referral to %s", (state, slug) => {
      expect(nextStepSlug({ state, referrals: [], awaitingConfirmationSince: null })).toBe(slug);
    });

    it.each(BY_STATE)("should name a shipped guide for %s", (state) => {
      const slug = nextStepSlug({ state, referrals: [], awaitingConfirmationSince: null });

      expect(slug === null || GUIDES.some((guide) => guide.slug === slug)).toBe(true);
    });

    it.each(BY_STATE)("should send %s to the referral guide while a referral waits to be sent or is with a Master", (state) => {
      for (const referralState of ["Open", "Claimed"] as const) {
        expect(nextStepSlug({ state, referrals: [{ state: referralState }], awaitingConfirmationSince: null })).toBe("raising-a-referral");
      }
    });

    it.each(BY_STATE)("should send %s to the direction guide when its live referral is Decided", (state) => {
      expect(nextStepSlug({ state, referrals: [{ state: "Closed" }, { state: "Decided" }], awaitingConfirmationSince: null })).toBe(
        "when-the-master-has-given-a-direction"
      );
    });

    it("should treat a referral with no published state as live, and give the guide true of every live state", () => {
      expect(nextStepSlug({ state: "Received", referrals: [{ state: null }], awaitingConfirmationSince: null })).toBe("raising-a-referral");
    });

    it("should leave the state to decide when every referral is closed or withdrawn", () => {
      const referrals = [{ state: "Closed" as const }, { state: "Withdrawn" as const }];

      expect(nextStepSlug({ state: "AwaitingEnrolment", referrals, awaitingConfirmationSince: null })).toBe("enrolling-an-application");
    });

    it("should leave the state to decide when the referrals could not be read", () => {
      expect(nextStepSlug({ state: "AwaitingSignature", referrals: null, awaitingConfirmationSince: undefined })).toBe("asking-the-applicant-to-sign");
    });

    it("should send a Returned case waiting for the applicant's answer to the applicant-response guide, not the returns guide", () => {
      expect(nextStepSlug({ state: "Returned", referrals: [{ state: "Closed" }], awaitingConfirmationSince: WAITING_SINCE })).toBe(
        "when-the-master-has-given-a-direction"
      );
    });

    it.each(BY_STATE)("should put a pending confirmation on %s before its live referral and its state", (state) => {
      expect(nextStepSlug({ state, referrals: [{ state: "Open" }], awaitingConfirmationSince: WAITING_SINCE.toISOString() })).toBe(
        "when-the-master-has-given-a-direction"
      );
    });

    it("should name no guide for a case with no state", () => {
      expect(nextStepSlug({ state: null, referrals: [], awaitingConfirmationSince: null })).toBeNull();
    });
  });

  describe("nextStepView", () => {
    it("should give a Caseworker the guide's title, summary and address", () => {
      expect(nextStepView(CASEWORKER, { state: "AwaitingEnrolment", referrals: [], awaitingConfirmationSince: null })).toEqual({
        heading: "What next?",
        title: "Enrolling an application",
        summary: GUIDES.find((guide) => guide.slug === "enrolling-an-application")?.summary,
        href: "/guidance/enrolling-an-application"
      });
    });

    it("should draw no panel when no guide applies", () => {
      expect(nextStepView(CASEWORKER, { state: "Enroled", referrals: [], awaitingConfirmationSince: null })).toBeNull();
    });

    it("should draw no panel for a user who may not read the guide", () => {
      for (const user of [JUDGE, NO_ACCESS]) {
        expect(nextStepView(user, { state: "Received", referrals: [], awaitingConfirmationSince: null })).toBeNull();
      }
    });
  });
});
