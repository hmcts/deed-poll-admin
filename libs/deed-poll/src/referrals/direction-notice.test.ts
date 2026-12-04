import { REFERRAL_STATE, type Referral } from "@hmcts/deed-poll-api-client";
import { describe, expect, it } from "vitest";
import { buildDirectionNotice } from "./direction-notice.js";

const OPEN: Referral = {
  id: "ref-open",
  state: "Open",
  reasons: ["Other"],
  notes: "Check the evidence.",
  urgency: "Normal",
  urgencyReason: null,
  migrated: false,
  claimedBy: null,
  claimedAt: null,
  decision: null,
  directionsText: null,
  changesToStandardPublication: null,
  decisionDate: null,
  decidedBy: null,
  createdBy: "A Caseworker",
  modifiedBy: "A Caseworker",
  createdOn: new Date("2026-05-13T08:44:00Z"),
  modifiedOn: new Date("2026-05-13T08:44:00Z")
};

const DECIDED: Referral = {
  ...OPEN,
  id: "ref-decided",
  state: "Decided",
  claimedBy: "Master Wren",
  claimedAt: new Date("2026-05-14T09:00:00Z"),
  decision: "Approved",
  directionsText: "Publish the last name only.",
  changesToStandardPublication: true,
  decisionDate: new Date("2026-05-15T10:30:00Z"),
  decidedBy: "Master Wren"
};

const MIGRATED_CASE = {
  publishToLondonGazette: true,
  masterName: "Master Smith",
  masterDirections: "Enrol once the declarant's consent is filed.",
  masterDecision: "Approved",
  masterDateOfDecision: "2024-03-18"
};

describe("referrals/direction-notice", () => {
  describe("live referrals", () => {
    it("should show a Decided referral's direction in the referral page's words", () => {
      const notice = buildDirectionNotice([DECIDED], { publishToLondonGazette: false });

      expect(notice).toEqual({
        source: "live",
        referralId: "ref-decided",
        decision: "Approved",
        directionsText: "Publish the last name only.",
        decidedBy: "Master Wren",
        decidedOn: expect.stringContaining("15 May 2026"),
        changesToStandardPublication: true,
        stillSetToPublish: false,
        otherDirections: 0
      });
    });

    it("should still show the direction once the office has closed the referral", () => {
      const notice = buildDirectionNotice([{ ...DECIDED, state: "Closed" }], {});

      expect(notice?.referralId).toBe("ref-decided");
    });

    it.each(REFERRAL_STATE.filter((state) => state !== "Decided" && state !== "Closed"))(
      "should show nothing for a referral in %s, which holds no direction",
      (state) => {
        expect(buildDirectionNotice([{ ...OPEN, state }], {})).toBeNull();
      }
    );

    it("should show nothing for a Claimed referral whose Master withdrew the direction", () => {
      // api clears the direction columns and returns the referral to Claimed.
      const withdrawn: Referral = { ...DECIDED, state: "Claimed", decision: null, directionsText: null, decisionDate: null, decidedBy: null };

      expect(buildDirectionNotice([withdrawn], {})).toBeNull();
    });

    it("should show the latest direction by decision date and count the others", () => {
      const older: Referral = { ...DECIDED, id: "ref-older", state: "Closed", decisionDate: new Date("2026-04-01T10:00:00Z") };
      const undated: Referral = { ...DECIDED, id: "ref-undated", state: "Closed", decisionDate: null };

      const notice = buildDirectionNotice([older, undated, DECIDED, OPEN], {});

      expect(notice?.referralId).toBe("ref-decided");
      expect(notice?.otherDirections).toBe(2);
    });

    it("should sort a direction with an unreadable decision date below a dated one", () => {
      const older: Referral = { ...DECIDED, id: "ref-older", decisionDate: new Date("2026-04-01T10:00:00Z") };
      const unreadable = { ...DECIDED, id: "ref-unreadable", decisionDate: "not a date" } as unknown as Referral;

      const notice = buildDirectionNotice([unreadable, older], {});

      expect(notice?.referralId).toBe("ref-older");
      expect(notice?.otherDirections).toBe(1);
    });

    it("should still show a direction when no directed referral has a decision date", () => {
      const first: Referral = { ...DECIDED, id: "ref-a", decisionDate: null };
      const second: Referral = { ...DECIDED, id: "ref-b", decisionDate: null };

      const notice = buildDirectionNotice([first, second], {});

      expect(notice?.source).toBe("live");
      expect(notice?.otherDirections).toBe(1);
    });

    it("should break a tie on decision date by the greater id, as api's Gazette flag does, in either input order", () => {
      const at = new Date("2026-05-15T10:30:00Z");
      const lower: Referral = { ...DECIDED, id: "0a7c1d2e-0000-4000-8000-000000000001", decisionDate: at, changesToStandardPublication: false };
      const greater: Referral = { ...DECIDED, id: "F3B0C4D5-0000-4000-8000-000000000002", decisionDate: at };

      const notices = [buildDirectionNotice([lower, greater], {}), buildDirectionNotice([greater, lower], {})];

      expect(notices.map((notice) => notice?.referralId)).toEqual([greater.id, greater.id]);
    });

    it("should break a tie between undated directions by the greater id", () => {
      const lower: Referral = { ...DECIDED, id: "ref-a", decisionDate: null };
      const greater: Referral = { ...DECIDED, id: "ref-b", decisionDate: null };

      expect(buildDirectionNotice([greater, lower], {})?.referralId).toBe("ref-b");
      expect(buildDirectionNotice([lower, greater], {})?.referralId).toBe("ref-b");
    });

    it("should keep an unanswered publication question null, never false", () => {
      const notice = buildDirectionNotice([{ ...DECIDED, changesToStandardPublication: null }], {});

      expect(notice?.changesToStandardPublication).toBeNull();
    });

    it("should keep a No answer false", () => {
      const notice = buildDirectionNotice([{ ...DECIDED, changesToStandardPublication: false }], {});

      expect(notice?.changesToStandardPublication).toBe(false);
    });

    it("should give null directions when the Master gave none, leaving the placeholder to the page", () => {
      expect(buildDirectionNotice([{ ...DECIDED, directionsText: "" }], {})?.directionsText).toBeNull();
      expect(buildDirectionNotice([{ ...DECIDED, directionsText: "   " }], {})?.directionsText).toBeNull();
      expect(buildDirectionNotice([{ ...DECIDED, directionsText: null }], {})?.directionsText).toBeNull();
    });

    it("should keep the directions text as written, line breaks included", () => {
      const text = "Publish the last name only.\nDo not publish the old forenames.";

      expect(buildDirectionNotice([{ ...DECIDED, directionsText: text }], {})?.directionsText).toBe(text);
    });

    it("should say Not recorded for a decided referral whose decision fields did not arrive", () => {
      const notice = buildDirectionNotice([{ ...DECIDED, decision: null, decidedBy: null, decisionDate: null }], {});

      expect(notice).toMatchObject({ decision: "Not recorded", decidedBy: "Not recorded", decidedOn: "Not recorded" });
    });

    it("should prefer a live direction to the previous system's record", () => {
      expect(buildDirectionNotice([DECIDED], MIGRATED_CASE)?.source).toBe("live");
    });

    it("should say the case is still set to publish only when publishToLondonGazette is true", () => {
      expect(buildDirectionNotice([DECIDED], { publishToLondonGazette: true })?.stillSetToPublish).toBe(true);
      expect(buildDirectionNotice([DECIDED], { publishToLondonGazette: false })?.stillSetToPublish).toBe(false);
      expect(buildDirectionNotice([DECIDED], {})?.stillSetToPublish).toBe(false);
    });

    it("should not say a Customise case is set to be published in full", () => {
      const notice = buildDirectionNotice([DECIDED], { publishToLondonGazette: true, gazettePublication: "Customise" });

      expect(notice?.stillSetToPublish).toBe(false);
      expect(buildDirectionNotice([DECIDED], { publishToLondonGazette: true, gazettePublication: "Publish" })?.stillSetToPublish).toBe(true);
    });
  });

  describe("previous system", () => {
    it("should show a migrated case's decision and directions, with no publication answer", () => {
      const notice = buildDirectionNotice([], MIGRATED_CASE);

      expect(notice).toEqual({
        source: "previousSystem",
        referralId: null,
        decision: "Approved",
        directionsText: "Enrol once the declarant's consent is filed.",
        decidedBy: "Master Smith",
        decidedOn: "18 March 2024",
        changesToStandardPublication: null,
        stillSetToPublish: true,
        otherDirections: 0
      });
    });

    it("should be used when the only live referrals hold no direction", () => {
      expect(buildDirectionNotice([OPEN], MIGRATED_CASE)?.source).toBe("previousSystem");
    });

    it("should show directions alone when the previous system recorded no decision", () => {
      const notice = buildDirectionNotice([], { masterDirections: "Refer back if the parent objects." });

      expect(notice).toMatchObject({
        decision: "Not recorded",
        directionsText: "Refer back if the parent objects.",
        decidedBy: "Not recorded",
        decidedOn: "Not recorded"
      });
    });

    it("should show a decision with no directions", () => {
      expect(buildDirectionNotice([], { masterDecision: "Rejected" })).toMatchObject({ decision: "Rejected", directionsText: null });
    });

    it("should show nothing for a record holding neither a decision nor directions", () => {
      expect(buildDirectionNotice([], { dateReferred: "2024-03-04", masterName: "Master Smith" })).toBeNull();
    });

    it("should never treat publishToLondonGazette alone as a direction", () => {
      expect(buildDirectionNotice([], { publishToLondonGazette: true })).toBeNull();
      expect(buildDirectionNotice([], { publishToLondonGazette: false })).toBeNull();
    });

    it("should show nothing on a case with no referrals and no previous-system record", () => {
      expect(buildDirectionNotice([], {})).toBeNull();
    });
  });
});
