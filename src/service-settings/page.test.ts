import {
  ConflictError,
  ForbiddenError,
  findBankHolidays,
  findGazetteSettings,
  findMasters,
  findProcessSettings,
  InvalidInputError,
  MANAGE_PROCESS_CONFIG,
  saveBankHoliday,
  saveGazetteSettings,
  saveNewMaster,
  saveProcessSettings,
  UnauthorizedError
} from "@hmcts/deed-poll";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageRequest, pageResponse } from "../express-doubles.js";
import {
  addBankHolidaySection,
  addMasterSection,
  saveDeletionSection,
  saveDraftsSection,
  saveFeeSection,
  saveGazetteSection,
  saveProcessSection,
  showSettings
} from "./page.js";

vi.mock("@hmcts/deed-poll", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hmcts/deed-poll")>()),
  findBankHolidays: vi.fn(),
  findGazetteSettings: vi.fn(),
  findMasters: vi.fn(),
  findProcessSettings: vi.fn(),
  saveBankHoliday: vi.fn(),
  saveGazetteSettings: vi.fn(),
  saveNewMaster: vi.fn(),
  saveProcessSettings: vi.fn()
}));

const CALLER = { accessToken: "dm-token" };
const PROCESS = {
  referralClaimExpiryMinutes: 10080,
  reminderIntervalHours: 48,
  windowCap: 10,
  morningWindowStart: "07:00",
  morningWindowEnd: "10:30",
  afternoonWindowStart: "14:00",
  afternoonWindowEnd: "14:30",
  deletionGraceDays: 14,
  draftRetentionDays: 30,
  feeAmountPence: 1300,
  revision: 4,
  updatedBy: "Dee Manager",
  updatedAt: new Date("2026-10-20T09:30:00Z")
};
const STORED_VALUES = {
  processingDays: "7",
  reminderIntervalHours: "48",
  windowCap: "10",
  morningWindowStart: "07:00",
  morningWindowEnd: "10:30",
  afternoonWindowStart: "14:00",
  afternoonWindowEnd: "14:30",
  revision: "4"
};
const GAZETTE = { recipientEmail: "lg@example.com", revision: 2, updatedBy: "Admin", updatedAt: new Date("2026-10-08T10:00:00Z") };
const MASTER = { id: "6f1c1d4e-2a5b-4c3d-8e9f-0a1b2c3d4e5f", name: "Master Wren", email: "wren@example.test", available: false, linked: true, revision: 3 };
const HOLIDAY = { date: "2026-12-25", name: "Christmas Day" };
const EMPTY_MASTER_ADD = { values: { name: "", email: "" }, errors: {} };
const EMPTY_HOLIDAY_ADD = { values: { day: "", month: "", year: "", name: "" }, errors: {} };
const PROCESS_ONLY = { staff: true, judicial: false, capabilities: [MANAGE_PROCESS_CONFIG] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findProcessSettings).mockResolvedValue(PROCESS);
  vi.mocked(findGazetteSettings).mockResolvedValue(GAZETTE);
  vi.mocked(saveProcessSettings).mockResolvedValue(PROCESS);
  vi.mocked(saveGazetteSettings).mockResolvedValue(GAZETTE);
  vi.mocked(findMasters).mockResolvedValue([MASTER]);
  vi.mocked(findBankHolidays).mockResolvedValue([HOLIDAY]);
  vi.mocked(saveNewMaster).mockResolvedValue(MASTER);
  vi.mocked(saveBankHoliday).mockResolvedValue(HOLIDAY);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function request(options: { body?: unknown; query?: Record<string, unknown>; access?: unknown } = {}) {
  return pageRequest({ deliveryManager: true, accessToken: "dm-token", ...options });
}

function model(res: ReturnType<typeof pageResponse>) {
  return res.render.mock.calls[0]?.[1];
}

describe("service settings GET", () => {
  it("should read both sections with the caller's token and show the processing window in days", async () => {
    const res = pageResponse();

    await showSettings(request(), res);

    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(findGazetteSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.render.mock.calls[0]?.[0]).toBe("deed-polls/settings/index");
    expect(model(res).process).toEqual({
      isAvailable: true,
      values: STORED_VALUES,
      errors: {},
      isNeverChanged: false,
      updatedBy: "Dee Manager",
      updatedAt: "20 October 2026 at 10:30"
    });
    expect(model(res).deletion).toEqual({
      isAvailable: true,
      values: { deletionGraceDays: "14", referralClaimExpiryMinutes: "10080", revision: "4" }
    });
    expect(model(res).drafts).toEqual({
      isAvailable: true,
      values: { draftRetentionDays: "30", referralClaimExpiryMinutes: "10080", revision: "4" }
    });
    expect(model(res).gazette).toMatchObject({ isAvailable: true, values: { recipientEmail: "lg@example.com", revision: "2" }, isUnset: false });
    expect(model(res).errorList).toEqual([]);
  });

  it("should say the referral process has never been changed when api reports no attribution", async () => {
    vi.mocked(findProcessSettings).mockResolvedValue({ ...PROCESS, revision: 0, updatedBy: null, updatedAt: null });
    const res = pageResponse();

    await showSettings(request(), res);

    expect(model(res).process).toEqual({
      isAvailable: true,
      values: { ...STORED_VALUES, revision: "0" },
      errors: {},
      isNeverChanged: true,
      updatedBy: undefined,
      updatedAt: undefined
    });
  });

  it.each([
    [1440, "1"],
    [43200, "30"],
    [1470, "1.02"],
    [1439, "1.00"],
    [1441, "1.00"]
  ])("should show a processing window of %i minutes as %j days, never rounding a part-day", async (minutes, days) => {
    vi.mocked(findProcessSettings).mockResolvedValue({ ...PROCESS, referralClaimExpiryMinutes: minutes });
    const res = pageResponse();

    await showSettings(request(), res);

    expect(model(res).process.values.processingDays).toBe(days);
  });

  it("should draw a window time api holds no value for as an empty control", async () => {
    vi.mocked(findProcessSettings).mockResolvedValue({ ...PROCESS, afternoonWindowEnd: null });
    const res = pageResponse();

    await showSettings(request(), res);

    expect(model(res).process.values.afternoonWindowEnd).toBe("");
  });

  it("should neither read nor show the Gazette section when the caller does not hold ACCESS_GAZETTE", async () => {
    const res = pageResponse();

    await showSettings(request({ access: PROCESS_ONLY, query: { saved: "gazette-recipient" } }), res);

    expect(findGazetteSettings).not.toHaveBeenCalled();
    expect(model(res).gazette).toBeUndefined();
    expect(model(res).savedSection).toBeUndefined();
  });

  it("should degrade only the Gazette section when its read fails, and log why", async () => {
    vi.mocked(findGazetteSettings).mockRejectedValue(new Error("gazette down\nforged"));
    const res = pageResponse();

    await showSettings(request(), res);

    expect(model(res).gazette).toEqual({ isAvailable: false });
    expect(model(res).process.isAvailable).toBe(true);
    expect(console.error).toHaveBeenCalledWith("gazette settings unavailable: gazette downforged");
  });

  it("should still show the saved banner when the follow-up read of the saved section fails", async () => {
    vi.mocked(findProcessSettings).mockRejectedValue(new Error("api unavailable"));
    const res = pageResponse();

    await showSettings(request({ query: { saved: "process-settings" } }), res);

    expect(model(res).savedSection).toBe("process-settings");
    expect(model(res).process).toEqual({ isAvailable: false });
    expect(model(res).deletion).toEqual({ isAvailable: false });
    expect(model(res).drafts).toEqual({ isAvailable: false });
    expect(model(res).gazette.isAvailable).toBe(true);
    expect(findProcessSettings).toHaveBeenCalledTimes(1);
  });

  it("should ignore a saved value that names no section", async () => {
    const res = pageResponse();

    await showSettings(request({ query: { saved: "<script>" } }), res);

    expect(model(res).savedSection).toBeUndefined();
  });

  it("should let api's 401 end the session rather than degrade a section", async () => {
    const error = new UnauthorizedError("token rejected");
    vi.mocked(findProcessSettings).mockRejectedValue(error);

    await expect(showSettings(request(), pageResponse())).rejects.toBe(error);
  });
});

describe("process section POST", () => {
  const body = { ...STORED_VALUES, processingDays: " 14 ", morningWindowStart: "07:15" };

  it("should save every field and no grace period, the window in minutes, with the original revision and redirect to the saved section", async () => {
    const res = pageResponse();

    // A posted grace period is not this section's: the referral process sends its seven fields and never that one.
    await saveProcessSection(request({ body: { ...body, updatedBy: "forged", deletionGraceDays: "30" } }), res);

    expect(saveProcessSettings).toHaveBeenCalledExactlyOnceWith(
      {
        referralClaimExpiryMinutes: 20160,
        reminderIntervalHours: 48,
        windowCap: 10,
        morningWindowStart: "07:15",
        morningWindowEnd: "10:30",
        afternoonWindowStart: "14:00",
        afternoonWindowEnd: "14:30",
        revision: 4
      },
      CALLER
    );
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=process-settings#process-settings");
    expect(findProcessSettings).not.toHaveBeenCalled();
    expect(findGazetteSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["processing window", { processingDays: "31" }, "processingDays", "Enter the processing window as a whole number of days from 1 to 30"],
    ["reminder interval", { reminderIntervalHours: "+2" }, "reminderIntervalHours", "Enter the reminder interval as a whole number of hours from 1 to 168"],
    ["cap", { windowCap: "" }, "windowCap", "Enter the referrals in each window as a whole number from 1 to 100"],
    ["morning start", { morningWindowStart: "7:00" }, "morningWindowStart", expect.stringContaining("morning window’s start")],
    ["afternoon end", { afternoonWindowEnd: "14:20" }, "afternoonWindowEnd", expect.stringContaining("afternoon window’s end")],
    ["morning ordering", { morningWindowEnd: "06:00" }, "morningWindowEnd", "The morning window must end after it starts"],
    ["window ordering", { afternoonWindowStart: "10:00" }, "afternoonWindowStart", "The afternoon window must start after the morning window ends"],
    [
      "afternoon ordering",
      { afternoonWindowEnd: "13:00", afternoonWindowStart: "13:00" },
      "afternoonWindowEnd",
      "The afternoon window must end after it starts"
    ]
  ])("should refuse an invalid %s with no write, keeping the typed text and original revision", async (_name, change, control, message) => {
    const res = pageResponse();
    const input = { ...body, ...change };

    await saveProcessSection(request({ body: input }), res);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).process).toEqual({ isAvailable: true, values: input, errors: { [control]: message } });
    expect(model(res).errorList).toEqual([{ text: message, href: `#${control}` }]);
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(findGazetteSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
  });

  it("should list every refused control in the page's order", async () => {
    const res = pageResponse();

    await saveProcessSection(request({ body: { ...body, afternoonWindowEnd: "x", processingDays: "0" } }), res);

    expect(model(res).errorList.map((each: { href: string }) => each.href)).toEqual(["#processingDays", "#afternoonWindowEnd"]);
  });

  it("should redraw a repeated control empty and refuse it", async () => {
    const res = pageResponse();

    await saveProcessSection(request({ body: { ...body, processingDays: ["1", "2"] } }), res);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(res).process.values.processingDays).toBe("");
    expect(model(res).process.errors.processingDays).toBeDefined();
  });

  it("should require a reload for a missing revision rather than read a fresh one", async () => {
    const res = pageResponse();
    const { revision: _revision, ...withoutRevision } = body;

    await saveProcessSection(request({ body: withoutRevision }), res);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(res).process.reloadText).toBe("Reload the settings before saving");
    expect(model(res).errorList).toEqual([{ text: "Reload the settings before saving", href: "#reload-process-settings" }]);
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
  });

  it("should keep the typed text and original revision on api's 409, and require a reload", async () => {
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("private prose"));
    const res = pageResponse();

    await saveProcessSection(request({ body }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).process).toMatchObject({ values: body, errors: {}, reloadText: expect.stringContaining("has changed") });
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(saveProcessSettings).toHaveBeenCalledTimes(1);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([
    [
      [{ field: "referralClaimExpiryMinutes", message: "x" }],
      { errors: { processingDays: "Enter the processing window as a whole number of days from 1 to 30" } }
    ],
    [[{ field: "windowCap", message: "x" }], { errors: { windowCap: "Enter the referrals in each window as a whole number from 1 to 100" } }],
    [[{ field: "afternoonWindowStart", message: "x" }], { errors: { afternoonWindowStart: "The afternoon window must start after the morning window ends" } }],
    [[{ field: "morningWindowEnd", message: "x" }], { errors: { morningWindowEnd: "The morning window must end after it starts" } }],
    [
      [{ field: "reminderIntervalHours", message: "x" }],
      { errors: { reminderIntervalHours: "Enter the reminder interval as a whole number of hours from 1 to 168" } }
    ],
    [
      [{ field: "morningWindowStart", message: "x" }],
      { errors: { morningWindowStart: "Enter the morning window’s start as a time like 07:00, on the hour or at 15, 30 or 45 minutes past" } }
    ],
    [[{ field: "afternoonWindowEnd", message: "x" }], { errors: { afternoonWindowEnd: "The afternoon window must end after it starts" } }],
    [[{ field: "revision", message: "x" }], { errors: {}, reloadText: "Reload the settings before saving" }],
    [[{ field: "constructor", message: "x" }], { errors: {}, reloadText: "The referral process could not be saved. Reload the settings and try again." }],
    [[], { errors: {}, reloadText: "The referral process could not be saved. Reload the settings and try again." }]
  ])("should map api's 400 naming %j to its control", async (errors, expected) => {
    vi.mocked(saveProcessSettings).mockRejectedValue(new InvalidInputError("private prose", errors));
    const res = pageResponse();

    await saveProcessSection(request({ body }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).process).toEqual({ isAvailable: true, values: body, ...expected });
  });

  it.each([
    ["local validation", () => undefined, { ...body, processingDays: "x" }, 400],
    ["api 400", () => vi.mocked(saveProcessSettings).mockRejectedValue(new InvalidInputError("x", [])), body, 400],
    ["api 409", () => vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("x")), body, 409]
  ])("should degrade the Gazette section with no form when its read fails after %s, keeping the primary errors", async (_name, arrange, input, status) => {
    arrange();
    vi.mocked(findGazetteSettings).mockRejectedValue(new Error("gazette down"));
    const res = pageResponse();

    await saveProcessSection(request({ body: input }), res);

    expect(res.status).toHaveBeenCalledWith(status);
    expect(model(res).gazette).toEqual({ isAvailable: false });
    expect(model(res).errorList.length).toBeGreaterThan(0);
  });

  it("should never read the Gazette settings for a caller without ACCESS_GAZETTE", async () => {
    const res = pageResponse();

    await saveProcessSection(request({ access: PROCESS_ONLY, body: { ...body, revision: "x" } }), res);

    expect(findGazetteSettings).not.toHaveBeenCalled();
    expect(model(res).gazette).toBeUndefined();
  });

  it.each([new Error("unavailable"), new ForbiddenError("forbidden"), new UnauthorizedError("unauthorized")])(
    "should propagate $name unchanged without rendering",
    async (error) => {
      vi.mocked(saveProcessSettings).mockRejectedValue(error);
      const res = pageResponse();

      await expect(saveProcessSection(request({ body }), res)).rejects.toBe(error);

      expect(res.render).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    }
  );
});

describe("Application deletion section POST", () => {
  const body = { deletionGraceDays: " 21 ", referralClaimExpiryMinutes: "10080", revision: "4" };
  const GRACE_ERROR = "Enter the grace period as a whole number of days from 1 to 90";

  it("should send only the grace period, the stored processing window and the original revision, and redirect to the tab", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDeletionSection(request({ body: { ...body, windowCap: "99", updatedBy: "forged" } }), res);

    // Assert
    expect(saveProcessSettings).toHaveBeenCalledExactlyOnceWith({ deletionGraceDays: 21, referralClaimExpiryMinutes: 10080, revision: 4 }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=deletion#deletion");
    expect(findProcessSettings).not.toHaveBeenCalled();
  });

  it.each(["", "0", "91", "+2", "2.0", "1e1"])("should refuse grace period %j with no write, keeping the typed text", async (deletionGraceDays) => {
    // Arrange
    const res = pageResponse();
    const input = { ...body, deletionGraceDays };

    // Act
    await saveDeletionSection(request({ body: input }), res);

    // Assert
    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).deletion).toEqual({ isAvailable: true, values: input, error: GRACE_ERROR });
    expect(model(res).errorList).toEqual([{ text: GRACE_ERROR, href: "#deletionGraceDays" }]);
  });

  it("should refuse an absent grace period, and redraw a repeated one empty", async () => {
    const absent = pageResponse();
    const repeated = pageResponse();
    const { deletionGraceDays: _days, ...withoutDays } = body;

    await saveDeletionSection(request({ body: withoutDays }), absent);
    await saveDeletionSection(request({ body: { ...body, deletionGraceDays: ["1", "2"] } }), repeated);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(absent).deletion).toMatchObject({ values: { deletionGraceDays: "" }, error: GRACE_ERROR });
    expect(model(repeated).deletion).toMatchObject({ values: { deletionGraceDays: "" }, error: GRACE_ERROR });
  });

  it.each([
    ["a missing revision", { revision: undefined }],
    ["a forged processing window", { referralClaimExpiryMinutes: "1e4" }]
  ])("should require a reload for %s rather than read a fresh one", async (_name, change) => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDeletionSection(request({ body: { ...body, ...change } }), res);

    // Assert
    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(res).deletion.reloadText).toBe("Reload the settings before saving");
    expect(model(res).errorList).toEqual([{ text: "Reload the settings before saving", href: "#reload-deletion" }]);
  });

  it("should redraw the section from the body and re-read the row only for the referral process", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDeletionSection(request({ body: { ...body, deletionGraceDays: "0" } }), res);

    // Assert
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(model(res).process).toMatchObject({ isAvailable: true, values: STORED_VALUES });
    expect(model(res).deletion.values.deletionGraceDays).toBe("0");
  });

  it("should keep the typed text and original revision on api's 409, and require a reload", async () => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("private prose"));
    const res = pageResponse();

    // Act
    await saveDeletionSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).deletion).toEqual({ isAvailable: true, values: body, reloadText: expect.stringContaining("have changed") });
    expect(model(res).errorList).toEqual([{ text: expect.stringContaining("have changed"), href: "#reload-deletion" }]);
    expect(saveProcessSettings).toHaveBeenCalledTimes(1);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([
    [[{ field: "deletionGraceDays", message: "x" }], { error: "Enter the grace period as a whole number of days from 1 to 90" }],
    [[{ field: "revision", message: "x" }], { reloadText: "Reload the settings before saving" }],
    [[{ field: "referralClaimExpiryMinutes", message: "x" }], { reloadText: "The grace period could not be saved. Reload the settings and try again." }],
    [[], { reloadText: "The grace period could not be saved. Reload the settings and try again." }]
  ])("should map api's 400 naming %j", async (errors, expected) => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new InvalidInputError("private prose", errors));
    const res = pageResponse();

    // Act
    await saveDeletionSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).deletion).toEqual({ isAvailable: true, values: body, ...expected });
  });

  it("should degrade the referral process with no form when its read fails after a refusal", async () => {
    vi.mocked(findProcessSettings).mockRejectedValue(new Error("down"));
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("x"));
    const res = pageResponse();

    await saveDeletionSection(request({ body }), res);

    expect(model(res).process).toEqual({ isAvailable: false });
    expect(model(res).deletion.isAvailable).toBe(true);
    expect(model(res).errorList).toHaveLength(1);
  });

  it("should use the Welsh content's messages for a Welsh request", async () => {
    const res = pageResponse();
    res.locals.locale = "cy";

    await saveDeletionSection(request({ body: { ...body, deletionGraceDays: "x" } }), res);

    expect(model(res).deletion.error).toBe(GRACE_ERROR);
  });

  it.each([new Error("unavailable"), new ForbiddenError("forbidden"), new UnauthorizedError("unauthorized")])(
    "should propagate $name unchanged without rendering",
    async (error) => {
      vi.mocked(saveProcessSettings).mockRejectedValue(error);
      const res = pageResponse();

      await expect(saveDeletionSection(request({ body }), res)).rejects.toBe(error);

      expect(res.render).not.toHaveBeenCalled();
    }
  );
});

describe("Drafts section POST", () => {
  const body = { draftRetentionDays: " 21 ", referralClaimExpiryMinutes: "10080", revision: "4" };
  const RETENTION_ERROR = "Enter how long to keep saved applications as a whole number of days from 1 to 90";

  it("should send only the retention period, the stored processing window and the original revision, and redirect to the tab", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDraftsSection(request({ body: { ...body, windowCap: "99", updatedBy: "forged" } }), res);

    // Assert
    expect(saveProcessSettings).toHaveBeenCalledExactlyOnceWith({ draftRetentionDays: 21, referralClaimExpiryMinutes: 10080, revision: 4 }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=drafts#drafts");
    expect(findProcessSettings).not.toHaveBeenCalled();
  });

  it.each(["", "0", "91", "+2", "2.0", "1e1"])("should refuse retention period %j with no write, keeping the typed text", async (draftRetentionDays) => {
    // Arrange
    const res = pageResponse();
    const input = { ...body, draftRetentionDays };

    // Act
    await saveDraftsSection(request({ body: input }), res);

    // Assert
    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).drafts).toEqual({ isAvailable: true, values: input, error: RETENTION_ERROR });
    expect(model(res).errorList).toEqual([{ text: RETENTION_ERROR, href: "#draftRetentionDays" }]);
  });

  it("should refuse an absent retention period, and redraw a repeated one empty", async () => {
    const absent = pageResponse();
    const repeated = pageResponse();
    const { draftRetentionDays: _days, ...withoutDays } = body;

    await saveDraftsSection(request({ body: withoutDays }), absent);
    await saveDraftsSection(request({ body: { ...body, draftRetentionDays: ["1", "2"] } }), repeated);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(absent).drafts).toMatchObject({ values: { draftRetentionDays: "" }, error: RETENTION_ERROR });
    expect(model(repeated).drafts).toMatchObject({ values: { draftRetentionDays: "" }, error: RETENTION_ERROR });
  });

  it.each([
    ["a missing revision", { revision: undefined }],
    ["a forged processing window", { referralClaimExpiryMinutes: "1e4" }]
  ])("should require a reload for %s rather than read a fresh one", async (_name, change) => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDraftsSection(request({ body: { ...body, ...change } }), res);

    // Assert
    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(res).drafts.reloadText).toBe("Reload the settings before saving");
    expect(model(res).errorList).toEqual([{ text: "Reload the settings before saving", href: "#reload-drafts" }]);
  });

  it("should redraw the section from the body and re-read the row only for the referral process", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveDraftsSection(request({ body: { ...body, draftRetentionDays: "0" } }), res);

    // Assert
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(model(res).process).toMatchObject({ isAvailable: true, values: STORED_VALUES });
    expect(model(res).drafts.values.draftRetentionDays).toBe("0");
  });

  it("should keep the typed text and original revision on api's 409, and require a reload", async () => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("private prose"));
    const res = pageResponse();

    // Act
    await saveDraftsSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).drafts).toEqual({ isAvailable: true, values: body, reloadText: expect.stringContaining("have changed") });
    expect(model(res).errorList).toEqual([{ text: expect.stringContaining("have changed"), href: "#reload-drafts" }]);
    expect(saveProcessSettings).toHaveBeenCalledTimes(1);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([
    [[{ field: "draftRetentionDays", message: "x" }], { error: "Enter how long to keep saved applications as a whole number of days from 1 to 90" }],
    [[{ field: "revision", message: "x" }], { reloadText: "Reload the settings before saving" }],
    [[{ field: "referralClaimExpiryMinutes", message: "x" }], { reloadText: "The retention period could not be saved. Reload the settings and try again." }],
    [[], { reloadText: "The retention period could not be saved. Reload the settings and try again." }]
  ])("should map api's 400 naming %j", async (errors, expected) => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new InvalidInputError("private prose", errors));
    const res = pageResponse();

    // Act
    await saveDraftsSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).drafts).toEqual({ isAvailable: true, values: body, ...expected });
  });

  it("should degrade the referral process with no form when its read fails after a refusal", async () => {
    vi.mocked(findProcessSettings).mockRejectedValue(new Error("down"));
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("x"));
    const res = pageResponse();

    await saveDraftsSection(request({ body }), res);

    expect(model(res).process).toEqual({ isAvailable: false });
    expect(model(res).drafts.isAvailable).toBe(true);
    expect(model(res).errorList).toHaveLength(1);
  });

  it("should use the Welsh content's messages for a Welsh request", async () => {
    const res = pageResponse();
    res.locals.locale = "cy";

    await saveDraftsSection(request({ body: { ...body, draftRetentionDays: "x" } }), res);

    expect(model(res).drafts.error).toBe(RETENTION_ERROR);
  });

  it.each([new Error("unavailable"), new ForbiddenError("forbidden"), new UnauthorizedError("unauthorized")])(
    "should propagate $name unchanged without rendering",
    async (error) => {
      vi.mocked(saveProcessSettings).mockRejectedValue(error);
      const res = pageResponse();

      await expect(saveDraftsSection(request({ body }), res)).rejects.toBe(error);

      expect(res.render).not.toHaveBeenCalled();
    }
  );
});

describe("Drafts section when api has no retention setting yet", () => {
  it("should say the setting is not available yet, with no form, and leave the other sections alone", async () => {
    // Arrange
    const { draftRetentionDays: _days, ...withoutField } = PROCESS;
    vi.mocked(findProcessSettings).mockResolvedValue(withoutField as never);
    const res = pageResponse();

    // Act
    await showSettings(request({}), res);

    // Assert
    expect(model(res).drafts).toEqual({ isAvailable: false, isNotAvailableYet: true });
    expect(model(res).deletion.isAvailable).toBe(true);
  });

  it("should say the setting is not available yet when api answers null", async () => {
    // Arrange
    vi.mocked(findProcessSettings).mockResolvedValue({ ...PROCESS, draftRetentionDays: null } as never);
    const res = pageResponse();

    // Act
    await showSettings(request({}), res);

    // Assert
    expect(model(res).drafts).toEqual({ isAvailable: false, isNotAvailableYet: true });
  });
});

describe("Citizen fee section on the page", () => {
  it("should show the stored fee as pounds and pence, with the processing window and revision for the hidden controls", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await showSettings(request(), res);

    // Assert
    expect(model(res).fee).toEqual({
      isAvailable: true,
      values: { feeAmount: "13.00", referralClaimExpiryMinutes: "10080", revision: "4" },
      isUnset: false
    });
  });

  it("should warn that no fee is set, over an empty field, when api answers null", async () => {
    // Arrange
    vi.mocked(findProcessSettings).mockResolvedValue({ ...PROCESS, feeAmountPence: null });
    const res = pageResponse();

    // Act
    await showSettings(request(), res);

    // Assert
    expect(model(res).fee).toEqual({
      isAvailable: true,
      values: { feeAmount: "", referralClaimExpiryMinutes: "10080", revision: "4" },
      isUnset: true
    });
  });

  it("should say the setting is not available yet, with no form, when api omits the field", async () => {
    // Arrange
    const { feeAmountPence: _fee, ...withoutField } = PROCESS;
    vi.mocked(findProcessSettings).mockResolvedValue(withoutField);
    const res = pageResponse();

    // Act
    await showSettings(request(), res);

    // Assert
    expect(model(res).fee).toEqual({ isAvailable: false, isNotAvailableYet: true });
    expect(model(res).drafts.isAvailable).toBe(true);
  });

  it("should degrade to the unavailable sentence when the row cannot be read", async () => {
    // Arrange
    vi.mocked(findProcessSettings).mockRejectedValue(new Error("down"));
    const res = pageResponse();

    // Act
    await showSettings(request(), res);

    // Assert
    expect(model(res).fee).toEqual({ isAvailable: false });
  });
});

describe("Citizen fee section POST", () => {
  const body = { feeAmount: " 12.50 ", referralClaimExpiryMinutes: "10080", revision: "4" };
  const FEE_ERROR = "Enter the application fee in pounds from 0.01 to 1000.00, like 13 or 13.50";

  it("should send the fee in pence, the stored processing window and the original revision, and redirect to the tab", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveFeeSection(request({ body: { ...body, draftRetentionDays: "90", feeAmountPence: "1", updatedBy: "forged" } }), res);

    // Assert
    expect(saveProcessSettings).toHaveBeenCalledExactlyOnceWith({ feeAmountPence: 1250, referralClaimExpiryMinutes: 10080, revision: 4 }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=fee#fee");
    expect(findProcessSettings).not.toHaveBeenCalled();
  });

  it.each(["", " ", "0", "0.00", "1000.01", "12.505", "-1", "£12", "1,000", "1e2", "abc"])(
    "should refuse fee %j with no write, keeping the typed text",
    async (feeAmount) => {
      // Arrange
      const res = pageResponse();
      const input = { ...body, feeAmount };

      // Act
      await saveFeeSection(request({ body: input }), res);

      // Assert
      expect(saveProcessSettings).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(model(res).fee).toEqual({ isAvailable: true, values: input, isUnset: false, error: FEE_ERROR });
      expect(model(res).errorList).toEqual([{ text: FEE_ERROR, href: "#feeAmount" }]);
    }
  );

  it("should refuse an absent fee, and redraw a repeated one empty", async () => {
    const absent = pageResponse();
    const repeated = pageResponse();
    const { feeAmount: _fee, ...withoutFee } = body;

    await saveFeeSection(request({ body: withoutFee }), absent);
    await saveFeeSection(request({ body: { ...body, feeAmount: ["13", "14"] } }), repeated);

    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(absent).fee).toMatchObject({ values: { feeAmount: "" }, error: FEE_ERROR });
    expect(model(repeated).fee).toMatchObject({ values: { feeAmount: "" }, error: FEE_ERROR });
  });

  it.each([
    ["a missing revision", { revision: undefined }],
    ["a forged processing window", { referralClaimExpiryMinutes: "1e4" }]
  ])("should require a reload for %s rather than read a fresh one", async (_name, change) => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveFeeSection(request({ body: { ...body, ...change } }), res);

    // Assert
    expect(saveProcessSettings).not.toHaveBeenCalled();
    expect(model(res).fee.reloadText).toBe("Reload the settings before saving");
    expect(model(res).errorList).toEqual([{ text: "Reload the settings before saving", href: "#reload-fee" }]);
  });

  it("should redraw the section from the body and re-read the row only for the other sections", async () => {
    // Arrange
    const res = pageResponse();

    // Act
    await saveFeeSection(request({ body: { ...body, feeAmount: "0" } }), res);

    // Assert
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(model(res).process).toMatchObject({ isAvailable: true, values: STORED_VALUES });
    expect(model(res).fee.values.feeAmount).toBe("0");
  });

  it("should keep the typed text and original revision on api's 409, and require a reload", async () => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new ConflictError("private prose"));
    const res = pageResponse();

    // Act
    await saveFeeSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).fee).toEqual({ isAvailable: true, values: body, isUnset: false, reloadText: expect.stringContaining("have changed") });
    expect(model(res).errorList).toEqual([{ text: expect.stringContaining("have changed"), href: "#reload-fee" }]);
    expect(saveProcessSettings).toHaveBeenCalledTimes(1);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([
    [[{ field: "feeAmountPence", message: "x" }], { error: "Enter the application fee in pounds from 0.01 to 1000.00, like 13 or 13.50" }],
    [[{ field: "revision", message: "x" }], { reloadText: "Reload the settings before saving" }],
    [[{ field: "referralClaimExpiryMinutes", message: "x" }], { reloadText: "The citizen fee could not be saved. Reload the settings and try again." }],
    [[], { reloadText: "The citizen fee could not be saved. Reload the settings and try again." }]
  ])("should map api's 400 naming %j", async (errors, expected) => {
    // Arrange
    vi.mocked(saveProcessSettings).mockRejectedValue(new InvalidInputError("private prose", errors));
    const res = pageResponse();

    // Act
    await saveFeeSection(request({ body }), res);

    // Assert
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).fee).toEqual({ isAvailable: true, values: body, isUnset: false, ...expected });
  });

  it.each([new Error("unavailable"), new ForbiddenError("forbidden"), new UnauthorizedError("unauthorized")])(
    "should propagate $name unchanged without rendering",
    async (error) => {
      vi.mocked(saveProcessSettings).mockRejectedValue(error);
      const res = pageResponse();

      await expect(saveFeeSection(request({ body }), res)).rejects.toBe(error);

      expect(res.render).not.toHaveBeenCalled();
    }
  );
});

describe("the fee is sent only from its own section", () => {
  const forged = { feeAmount: "1.00", feeAmountPence: "100" };

  it.each([
    ["referral process", saveProcessSection, { ...STORED_VALUES }],
    ["application deletion", saveDeletionSection, { deletionGraceDays: "14", referralClaimExpiryMinutes: "10080", revision: "4" }],
    ["drafts", saveDraftsSection, { draftRetentionDays: "30", referralClaimExpiryMinutes: "10080", revision: "4" }]
  ])("should never send feeAmountPence from the %s section, even when one is posted", async (_name, save, body) => {
    // Arrange
    const res = pageResponse();

    // Act
    await save(request({ body: { ...body, ...forged } }), res);

    // Assert
    expect(saveProcessSettings).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveProcessSettings).mock.calls[0]?.[0]).not.toHaveProperty("feeAmountPence");
  });
});

describe("Gazette section POST", () => {
  const body = { recipientEmail: "  new@example.com  ", revision: "2" };

  it("should save only validated settings with the original revision and redirect to the saved section", async () => {
    const res = pageResponse();

    await saveGazetteSection(request({ body: { ...body, updatedBy: "forged" } }), res);

    expect(saveGazetteSettings).toHaveBeenCalledExactlyOnceWith({ recipientEmail: "new@example.com", revision: 2 }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=gazette-recipient#gazette-recipient");
  });

  it("should refuse a Delivery Manager without ACCESS_GAZETTE before reading or writing anything", async () => {
    const res = pageResponse();

    const refusal = saveGazetteSection(request({ access: PROCESS_ONLY, body }), res);

    await expect(refusal).rejects.toBeInstanceOf(ForbiddenError);
    await expect(refusal).rejects.toMatchObject({ reason: "role", requiredCapability: "ACCESS_GAZETTE" });
    expect(saveGazetteSettings).not.toHaveBeenCalled();
    expect(findProcessSettings).not.toHaveBeenCalled();
    expect(res.render).not.toHaveBeenCalled();
  });

  it.each(["", "bad", "a@example.com,b@example.com"])("should keep invalid input %j with no write and read the process section", async (recipientEmail) => {
    const res = pageResponse();

    await saveGazetteSection(request({ body: { recipientEmail, revision: "2" } }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).gazette.values).toEqual({ recipientEmail, revision: "2" });
    expect(model(res).errorList[0].href).toBe("#recipientEmail");
    expect(saveGazetteSettings).not.toHaveBeenCalled();
    expect(findGazetteSettings).not.toHaveBeenCalled();
    expect(findProcessSettings).toHaveBeenCalledExactlyOnceWith(CALLER);
  });

  it("should keep the typed text and original revision on api's 409, and require a reload", async () => {
    vi.mocked(saveGazetteSettings).mockRejectedValue(new ConflictError("private prose"));
    const res = pageResponse();

    await saveGazetteSection(request({ body }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).gazette).toMatchObject({ values: body, reloadText: expect.stringContaining("has changed") });
    expect(model(res).errorList).toEqual([{ text: expect.stringContaining("has changed"), href: "#reload-gazette-recipient" }]);
    expect(findGazetteSettings).not.toHaveBeenCalled();
  });

  it.each([
    [[{ field: "recipientEmail", message: "x" }], { emailError: "Enter a valid email address, like name@example.com" }],
    [[{ field: "revision", message: "x" }], { reloadText: "The recipient could not be saved. Reload the settings and try again." }]
  ])("should map api's 400 naming %j", async (errors, expected) => {
    vi.mocked(saveGazetteSettings).mockRejectedValue(new InvalidInputError("private prose", errors));
    const res = pageResponse();

    await saveGazetteSection(request({ body }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).gazette).toEqual({ isAvailable: true, values: body, isUnset: false, ...expected });
  });

  it.each([new Error("unavailable"), new ForbiddenError("forbidden"), new UnauthorizedError("unauthorized")])(
    "should propagate $name from the Gazette save unchanged without rendering",
    async (error) => {
      vi.mocked(saveGazetteSettings).mockRejectedValue(error);
      const res = pageResponse();

      await expect(saveGazetteSection(request({ body }), res)).rejects.toBe(error);

      expect(res.render).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    }
  );

  it("should degrade the process section with no form when its read fails after a refusal", async () => {
    vi.mocked(findProcessSettings).mockRejectedValue(new Error("down"));
    vi.mocked(saveGazetteSettings).mockRejectedValue(new ConflictError("x"));
    const res = pageResponse();

    await saveGazetteSection(request({ body }), res);

    expect(model(res).process).toEqual({ isAvailable: false });
    expect(model(res).errorList).toHaveLength(1);
  });
});

describe("service settings: Masters and bank holidays lists", () => {
  it("should read both lists with the caller's token, linking each row by an encoded path and showing dates as dd-mm-yy", async () => {
    const res = pageResponse();

    await showSettings(request(), res);

    expect(findMasters).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(findBankHolidays).toHaveBeenCalledExactlyOnceWith(CALLER);
    expect(model(res).masters).toEqual({
      isAvailable: true,
      rows: [
        {
          changePath: "/deed-polls/settings/masters/6f1c1d4e-2a5b-4c3d-8e9f-0a1b2c3d4e5f",
          name: "Master Wren",
          email: "wren@example.test",
          isAvailable: false,
          isLinked: true
        }
      ]
    });
    expect(model(res).bankHolidays).toEqual({
      isAvailable: true,
      rows: [{ removePath: "/deed-polls/settings/bank-holidays/2026-12-25/remove", date: "25-12-26", name: "Christmas Day" }]
    });
    expect(model(res).masterAdd).toEqual(EMPTY_MASTER_ADD);
    expect(model(res).holidayAdd).toEqual(EMPTY_HOLIDAY_ADD);
  });

  it("should degrade each list on its own to an unavailable state, keeping the rest of the page", async () => {
    vi.mocked(findMasters).mockRejectedValue(new Error("api down"));
    vi.mocked(findBankHolidays).mockRejectedValue(new Error("api down"));
    const res = pageResponse();

    await showSettings(request(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(model(res).masters).toEqual({ isAvailable: false });
    expect(model(res).bankHolidays).toEqual({ isAvailable: false });
    expect(model(res).process.isAvailable).toBe(true);
    expect(console.error).toHaveBeenCalledWith("masters unavailable: api down");
  });

  it.each(["master-added", "master-changed", "bank-holiday-added", "bank-holiday-removed"])("should show the %s banner", async (saved) => {
    const res = pageResponse();

    await showSettings(request({ query: { saved } }), res);

    expect(model(res).savedSection).toBe(saved);
  });

  it("should ignore a saved key the page did not send", async () => {
    const res = pageResponse();

    await showSettings(request({ query: { saved: "masters" } }), res);

    expect(model(res).savedSection).toBeUndefined();
  });
});

describe("service settings: add a Master", () => {
  it("should add the trimmed name and email and redirect to the Masters section", async () => {
    const res = pageResponse();

    await addMasterSection(request({ body: { name: " Master Wren ", email: " wren@example.test " } }), res);

    expect(saveNewMaster).toHaveBeenCalledExactlyOnceWith({ name: "Master Wren", email: "wren@example.test" }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=master-added#masters");
  });

  it("should redraw the typed values with each control's error and write nothing when the form is refused", async () => {
    const res = pageResponse();

    await addMasterSection(request({ body: { name: " ", email: "wren" } }), res);

    expect(saveNewMaster).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).masterAdd).toEqual({
      values: { name: " ", email: "wren" },
      errors: { name: "Enter the Master’s name, up to 200 characters", email: "Enter the Master’s email address, like name@example.com" }
    });
    expect(model(res).errorList).toEqual([
      { text: "Enter the Master’s name, up to 200 characters", href: "#master-name" },
      { text: "Enter the Master’s email address, like name@example.com", href: "#master-email" }
    ]);
    expect(findProcessSettings).toHaveBeenCalledOnce();
    expect(findMasters).toHaveBeenCalledOnce();
  });

  it("should say another Master has the address when api answers 409", async () => {
    vi.mocked(saveNewMaster).mockRejectedValue(new ConflictError("Another Master already has this email address.", [{ field: "email", message: "x" }]));
    const res = pageResponse();

    await addMasterSection(request({ body: { name: "Master Wren", email: "WREN@example.test" } }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).masterAdd).toEqual({
      values: { name: "Master Wren", email: "WREN@example.test" },
      errors: { email: "Another Master already has this email address" }
    });
  });

  it("should put api's 400 on the control it names, in this page's words", async () => {
    vi.mocked(saveNewMaster).mockRejectedValue(new InvalidInputError("Enter the Master's email address", [{ field: "email", message: "api's words" }]));
    const res = pageResponse();

    await addMasterSection(request({ body: { name: "Master Wren", email: "wren@example.test" } }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).masterAdd.errors).toEqual({ email: "Enter the Master’s email address, like name@example.com" });
    expect(model(res).masterAdd.refusedText).toBeUndefined();
  });

  it("should refuse in general terms when api's 400 names no control", async () => {
    vi.mocked(saveNewMaster).mockRejectedValue(new InvalidInputError("Only name, email and available", [{ field: "other", message: "x" }]));
    const res = pageResponse();

    await addMasterSection(request({ body: { name: "Master Wren", email: "wren@example.test" } }), res);

    expect(model(res).masterAdd).toMatchObject({ errors: {}, refusedText: "The Master could not be saved. Reload the settings and try again." });
  });

  it("should let any other failure reach the error pages", async () => {
    vi.mocked(saveNewMaster).mockRejectedValue(new ForbiddenError("nope"));

    await expect(addMasterSection(request({ body: { name: "Master Wren", email: "wren@example.test" } }), pageResponse())).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });
});

describe("service settings: add a bank holiday", () => {
  const BODY = { "date-day": "1", "date-month": "1", "date-year": "2029", name: "New Year’s Day" };

  it("should add the date as api's yyyy-MM-dd and redirect to the bank holidays section", async () => {
    const res = pageResponse();

    await addBankHolidaySection(request({ body: BODY }), res);

    expect(saveBankHoliday).toHaveBeenCalledExactlyOnceWith({ date: "2029-01-01", name: "New Year’s Day" }, CALLER);
    expect(res.redirect).toHaveBeenCalledWith(303, "/deed-polls/settings?saved=bank-holiday-added#bank-holidays");
  });

  it("should redraw the typed parts with the date's error and write nothing for a day that does not exist", async () => {
    const res = pageResponse();

    await addBankHolidaySection(request({ body: { ...BODY, "date-day": "30", "date-month": "2" } }), res);

    expect(saveBankHoliday).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(model(res).holidayAdd).toEqual({
      values: { day: "30", month: "2", year: "2029", name: "New Year’s Day" },
      errors: { date: "Enter the bank holiday’s date as a real date, like 25 12 2029" }
    });
    expect(model(res).errorList).toEqual([{ text: "Enter the bank holiday’s date as a real date, like 25 12 2029", href: "#bank-holiday-date-day" }]);
  });

  it("should say the date is already a bank holiday when api answers 409", async () => {
    vi.mocked(saveBankHoliday).mockRejectedValue(new ConflictError("This date is already a bank holiday."));
    const res = pageResponse();

    await addBankHolidaySection(request({ body: BODY }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(model(res).holidayAdd).toEqual({
      values: { day: "1", month: "1", year: "2029", name: "New Year’s Day" },
      errors: { date: "This date is already a bank holiday" }
    });
  });

  it("should put api's 400 on the date when api names it", async () => {
    vi.mocked(saveBankHoliday).mockRejectedValue(new InvalidInputError("date", [{ field: "date", message: "x" }]));
    const res = pageResponse();

    await addBankHolidaySection(request({ body: BODY }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(Object.keys(model(res).holidayAdd.errors)).toEqual(["date"]);
    expect(model(res).errorList).toEqual([{ text: model(res).holidayAdd.errors.date, href: "#bank-holiday-date-day" }]);
  });

  it("should put api's 400 on the name when api names it", async () => {
    vi.mocked(saveBankHoliday).mockRejectedValue(new InvalidInputError("name", [{ field: "name", message: "x" }]));
    const res = pageResponse();

    await addBankHolidaySection(request({ body: BODY }), res);

    expect(model(res).holidayAdd.errors).toEqual({ name: "Enter the bank holiday’s name, up to 200 characters" });
    expect(model(res).errorList).toEqual([{ text: "Enter the bank holiday’s name, up to 200 characters", href: "#bank-holiday-name" }]);
  });

  it("should refuse in general terms when api's 400 names no control", async () => {
    vi.mocked(saveBankHoliday).mockRejectedValue(new InvalidInputError("unknown", [{ field: "other", message: "x" }]));
    const res = pageResponse();

    await addBankHolidaySection(request({ body: BODY }), res);

    expect(model(res).holidayAdd).toMatchObject({ errors: {}, refusedText: "The bank holiday could not be saved. Reload the settings and try again." });
  });
});
