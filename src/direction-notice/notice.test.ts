import { findReferrals } from "@hmcts/deed-poll";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadDirectionNotice } from "./notice.js";

vi.mock("@hmcts/deed-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hmcts/deed-poll")>()),
  findReferrals: vi.fn()
}));

const CALLER = { accessToken: "caseworker-token" };

const DECIDED = {
  id: "ref-1",
  state: "Decided",
  decision: "Approved",
  directionsText: "Publish the last name only.",
  changesToStandardPublication: true,
  decisionDate: new Date("2026-05-15T10:30:00Z"),
  decidedBy: "Master Wren"
};

const MIGRATED_CASE = {
  publishToLondonGazette: false,
  masterName: "Master Smith",
  masterDirections: "Enrol once consent is filed.",
  masterDecision: "Approved",
  masterDateOfDecision: "2024-03-18"
};

describe("direction-notice/notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should reject with the case read's own error, observing it, when the case id is unusable", async () => {
    vi.mocked(findReferrals).mockRejectedValue(new Error("refused"));
    const caseError = new Error("case not found");
    const caseRead = Promise.reject(caseError);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);

    try {
      await expect(loadDirectionNotice("..", caseRead, CALLER, "en")).rejects.toBe(caseError);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("should give nothing when the case has no direction", async () => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, state: "Open", decision: null }] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({ publishToLondonGazette: true }), CALLER, "en");

    expect(notice).toBeNull();
  });

  it("should give a live direction's rows, a link to its referral and the publication warning", async () => {
    vi.mocked(findReferrals).mockResolvedValue([DECIDED] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({ publishToLondonGazette: true }), CALLER, "en");

    expect(notice).toMatchObject({
      state: "shown",
      heading: "Direction from the Master",
      link: { href: "/deed-polls/case-1/referrals/ref-1", text: "View the referral" },
      others: null,
      warning: {
        iconFallbackText: "Warning",
        directionsText: "Publish the last name only.",
        stillSetToPublish: expect.stringContaining("still set to be published in full")
      }
    });
    expect(notice?.state === "shown" && notice.rows.map((row) => [row.key.text, row.value.text])).toEqual([
      ["Decision", "Approved"],
      ["Directions", "Publish the last name only."],
      ["Changes to the standard publications in the Gazette", "Yes"],
      ["Decided by", "Master Wren"],
      ["Decision date", expect.stringContaining("15 May 2026")]
    ]);
  });

  it.each([
    [false, "No"],
    [null, "Not recorded"]
  ])("should draw no warning when the publication answer is %s, and say %s rather than collapse it", async (answer, words) => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, changesToStandardPublication: answer }] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({ publishToLondonGazette: true }), CALLER, "en");

    expect(notice).toMatchObject({ state: "shown", warning: null });
    expect(notice?.state === "shown" && notice.rows[2].value.text).toBe(words);
  });

  it("should draw no warning and no No for a Rejected direction, which stores no Gazette answer", async () => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, decision: "Rejected", changesToStandardPublication: null }] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({ publishToLondonGazette: true }), CALLER, "en");

    expect(notice).toMatchObject({ state: "shown", warning: null });
    expect(notice?.state === "shown" && notice.rows[2].value.text).not.toBe("No");
  });

  it("should leave out the still-set-to-publish sentence when the case is not set to publish", async () => {
    vi.mocked(findReferrals).mockResolvedValue([DECIDED] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({ publishToLondonGazette: false }), CALLER, "en");

    expect(notice).toMatchObject({ state: "shown", warning: { stillSetToPublish: null } });
  });

  it("should say Not provided for a direction with no text", async () => {
    vi.mocked(findReferrals).mockResolvedValue([{ ...DECIDED, directionsText: "  " }] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({}), CALLER, "en");

    expect(notice?.state === "shown" && notice.rows[1].value.text).toBe("Not provided");
    expect(notice).toMatchObject({ warning: { directionsText: null } });
  });

  it("should count the other directions and link them to the Referrals tab", async () => {
    const older = { ...DECIDED, id: "ref-0", state: "Closed", decisionDate: new Date("2026-04-01T10:00:00Z") };
    vi.mocked(findReferrals).mockResolvedValue([older, DECIDED] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({}), CALLER, "en");

    expect(notice).toMatchObject({
      link: { href: "/deed-polls/case-1/referrals/ref-1" },
      others: { text: "There is 1 other direction from the Master on this case.", href: "/deed-polls/case-1#referrals", linkText: "View all referrals" }
    });
  });

  it("should say the plural sentence when there is more than one other direction", async () => {
    const older = { ...DECIDED, id: "ref-0", state: "Closed", decisionDate: new Date("2026-04-01T10:00:00Z") };
    const oldest = { ...DECIDED, id: "ref-00", state: "Closed", decisionDate: new Date("2026-03-01T10:00:00Z") };
    vi.mocked(findReferrals).mockResolvedValue([oldest, older, DECIDED] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve({}), CALLER, "en");

    expect(notice).toMatchObject({ others: { text: "There are 2 other directions from the Master on this case." } });
  });

  it("should show a previous-system direction with no publication row, linked to the Referrals tab", async () => {
    vi.mocked(findReferrals).mockResolvedValue([] as never);

    const notice = await loadDirectionNotice("case-1", Promise.resolve(MIGRATED_CASE), CALLER, "en");

    expect(notice).toMatchObject({
      state: "shown",
      heading: "Direction from the Master (previous system)",
      link: { href: "/deed-polls/case-1#referrals" },
      warning: null
    });
    expect(notice?.state === "shown" && notice.rows.map((row) => row.key.text)).toEqual(["Decision", "Directions", "Decided by", "Decision date"]);
  });

  it("should say the directions could not be loaded, and log, when the referrals read fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findReferrals).mockRejectedValue(new Error("deed-poll-api call failed (unavailable)"));

    const notice = await loadDirectionNotice("case-1", Promise.resolve({}), CALLER, "en");

    expect(notice).toEqual({
      state: "unavailable",
      text: expect.stringContaining("could not be loaded"),
      link: { href: "/deed-polls/case-1#referrals", text: "View the referrals on this case" }
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("referrals unavailable"));
  });

  it("should ask for the referrals before the case read has answered", async () => {
    vi.mocked(findReferrals).mockResolvedValue([] as never);
    let answer: (record: object) => void = () => {};
    const caseRead = new Promise<object>((resolve) => {
      answer = resolve;
    });

    const loading = loadDirectionNotice("case-1", caseRead, CALLER, "en");

    expect(findReferrals).toHaveBeenCalledWith("case-1", CALLER);
    answer({});
    await expect(loading).resolves.toBeNull();
  });

  it("should reject with the case read's error and log nothing about the referrals", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findReferrals).mockRejectedValue(new Error("404"));
    const missing = new Error("case not found");

    await expect(loadDirectionNotice("case-1", Promise.reject(missing), CALLER, "en")).rejects.toBe(missing);
    expect(log).not.toHaveBeenCalled();
  });
});
