import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCase, getCase, listCases, patchCase } from "../api/client.js";
import { DEED_POLL_TYPE } from "../api/wire.js";
import {
  applyGazetteWrite,
  GAZETTE_DETAIL_FIELD,
  GAZETTE_DETAILS_EMPTY,
  GAZETTE_DETAILS_UNKNOWN,
  gazettePublicationOf,
  gazetteWithheldFor,
  sheetColumnsFor
} from "./gazette-publication.js";
import { type RunningMockApi, startMockApi } from "./server.js";

const PUBLISHED = { publishToLondonGazette: true, gazetteCustomised: false, gazetteDetails: [] };
const CUSTOMISED = { publishToLondonGazette: true, gazetteCustomised: true, gazetteDetails: [1, 7] };
const ALL = Array.from({ length: 27 }, (_, index) => index + 1);
const TEAM_LEADER = `x.${Buffer.from(JSON.stringify({ sub: "tester", roles: ["caseworker-deedpoll-team-leader"] })).toString("base64url")}.signature`;
const NEVER_PUBLISHED_FOR_TRANSGENDER_MINOR = ["newForename", "newMiddleName", "oldForename", "oldMiddleName"];

describe("gazettePublicationOf", () => {
  it("should derive the choice from the boolean and the stored customised flag", () => {
    expect(gazettePublicationOf(PUBLISHED)).toBe("Publish");
    expect(gazettePublicationOf(CUSTOMISED)).toBe("Customise");
    expect(gazettePublicationOf({ ...PUBLISHED, publishToLondonGazette: false })).toBe("DoNotPublish");
  });
});

describe("sheetColumnsFor", () => {
  it.each(DEED_POLL_TYPE.filter((type) => type !== "Minor" && type !== "MinorTransgender"))("should give an adult sheet every column for %s", (type) => {
    expect(sheetColumnsFor(type)).toEqual(ALL);
  });

  it.each(["Minor", "MinorTransgender"])("should leave marital status and the applicant's address off a %s sheet", (type) => {
    expect(sheetColumnsFor(type)).toEqual(ALL.filter((code) => ![11, 15, 16, 17, 18, 19].includes(code)));
  });
});

describe("applyGazetteWrite", () => {
  it("should clear the ticks when Publish is chosen and clear everything when Do not publish is", () => {
    expect(applyGazetteWrite(CUSTOMISED, { gazettePublication: "Publish" }, "Adult")).toEqual({ ok: true, stored: PUBLISHED });
    expect(applyGazetteWrite(CUSTOMISED, { gazettePublication: "DoNotPublish" }, "Adult")).toEqual({
      ok: true,
      stored: { publishToLondonGazette: false, gazetteCustomised: false, gazetteDetails: [] }
    });
  });

  it("should store Customise's ticks ascending, once each", () => {
    const result = applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [7, 1, 7, 3] }, "Adult");

    expect(result).toEqual({ ok: true, stored: { publishToLondonGazette: true, gazetteCustomised: true, gazetteDetails: [1, 3, 7] } });
  });

  it("should drop ticks a minor's sheet has no column for", () => {
    const result = applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [1, 11, 15, 19, 27] }, "Minor");

    expect(result).toMatchObject({ ok: true, stored: { gazetteDetails: [1, 27] } });
  });

  it("should drop the four first and middle names for a transgender minor, though an adult may tick them", () => {
    const ticks = [1, 5, 6, 8, 9, 7];

    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: ticks }, "MinorTransgender")).toMatchObject({
      ok: true,
      stored: { gazetteDetails: [1, 7] }
    });
    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: ticks }, "AdultTransgender")).toMatchObject({
      ok: true,
      stored: { gazetteDetails: [1, 5, 6, 7, 8, 9] }
    });
  });

  it("should refuse Customise with nothing ticked, or only ticks the type cannot publish, in api's sentence", () => {
    const refused = { ok: false, errors: [{ field: "gazetteDetails", message: GAZETTE_DETAILS_EMPTY }] };

    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [] }, "Adult")).toEqual(refused);
    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise" }, "Adult")).toEqual(refused);
    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [5, 6] }, "MinorTransgender")).toEqual(refused);
  });

  it.each([0, 28, -1, 1.5])("should refuse the number %s, which is not a sheet column", (code) => {
    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [1, code] }, "Adult")).toEqual({
      ok: false,
      errors: [{ field: "gazetteDetails", message: GAZETTE_DETAILS_UNKNOWN }]
    });
  });

  it.each([
    ["Publish", false],
    ["Customise", false],
    ["DoNotPublish", true]
  ] as const)("should refuse %s beside publishToLondonGazette %s, on the choice", (gazettePublication, publishToLondonGazette) => {
    const result = applyGazetteWrite(PUBLISHED, { gazettePublication, gazetteDetails: [1], publishToLondonGazette }, "Adult");

    expect(result).toMatchObject({ ok: false, errors: [{ field: "gazettePublication" }] });
  });

  it("should accept a boolean that agrees with the choice", () => {
    expect(applyGazetteWrite(PUBLISHED, { gazettePublication: "Customise", gazetteDetails: [1], publishToLondonGazette: true }, "Adult")).toMatchObject({
      ok: true
    });
  });

  it("should read the old boolean alone as Publish or Do not publish, and leave a published Customise case as it is", () => {
    expect(applyGazetteWrite(PUBLISHED, { publishToLondonGazette: false }, "Adult")).toMatchObject({ ok: true, stored: { publishToLondonGazette: false } });
    expect(applyGazetteWrite({ ...PUBLISHED, publishToLondonGazette: false }, { publishToLondonGazette: true }, "Adult")).toEqual({
      ok: true,
      stored: PUBLISHED
    });
    expect(applyGazetteWrite(CUSTOMISED, { publishToLondonGazette: true }, "Adult")).toEqual({ ok: true, stored: CUSTOMISED });
    expect(applyGazetteWrite(CUSTOMISED, { publishToLondonGazette: false }, "Adult")).toMatchObject({
      ok: true,
      stored: { gazetteCustomised: false, gazetteDetails: [] }
    });
  });

  it("should keep the stored choice when the write names neither", () => {
    expect(applyGazetteWrite(CUSTOMISED, {}, "Adult")).toEqual({ ok: true, stored: CUSTOMISED });
    expect(applyGazetteWrite(PUBLISHED, { gazetteDetails: [1] }, "Adult")).toEqual({ ok: true, stored: PUBLISHED });
  });
});

describe("gazetteWithheldFor", () => {
  it("should withhold nothing from a published adult", () => {
    expect(gazetteWithheldFor("Adult", PUBLISHED)).toEqual([]);
  });

  it("should always withhold the four first and middle names of a transgender minor, with no Customise", () => {
    expect(gazetteWithheldFor("MinorTransgender", PUBLISHED)).toEqual(NEVER_PUBLISHED_FOR_TRANSGENDER_MINOR.toSorted((a, b) => order(a) - order(b)));
  });

  it("should withhold every unticked column of a Customise case, in the sheet's order", () => {
    const stored = { ...CUSTOMISED, gazetteDetails: ALL.filter((code) => ![5, 11, 27].includes(code)) };

    expect(gazetteWithheldFor("Adult", stored)).toEqual(["newForename", "maritalStatus", "applicantEmail"]);
  });

  it("should not name a column a minor's sheet does not have, and keep a transgender minor's names blank whatever is ticked", () => {
    expect(gazetteWithheldFor("Minor", { ...CUSTOMISED, gazetteDetails: [1] })).not.toContain("maritalStatus");
    expect(gazetteWithheldFor("Minor", { ...CUSTOMISED, gazetteDetails: [1] })).not.toContain("applicantPostcode");
    expect(gazetteWithheldFor("MinorTransgender", { ...CUSTOMISED, gazetteDetails: [5, 7] })).toContain("newForename");
  });

  it("should withhold nothing from a case that is not published", () => {
    expect(gazetteWithheldFor("MinorTransgender", { publishToLondonGazette: false, gazetteCustomised: false, gazetteDetails: [] })).toEqual([]);
  });
});

function order(field: string): number {
  return Number(Object.entries(GAZETTE_DETAIL_FIELD).find(([, name]) => name === field)?.[0]);
}

describe("the mock api's cases", () => {
  let mock: RunningMockApi;
  const config = () => ({ baseUrl: mock.url, accessToken: TEAM_LEADER });
  const BASE = { dateReceived: new Date("2026-03-01T00:00:00Z"), type: "Adult" as const };

  beforeAll(async () => {
    mock = await startMockApi();
  });
  afterAll(async () => {
    await mock.close();
  });
  beforeEach(() => {
    mock.reset();
    mock.setScenario("happy-path");
  });

  it("should publish a new case and the old boolean alone as Publish, on the saved case and the detail", async () => {
    const created = await createCase(BASE, config());
    if (!created.ok) throw new Error("create failed");

    expect(created.data).toMatchObject({ publishToLondonGazette: true, gazettePublication: "Publish", gazetteDetails: [] });
    expect(await getCase(created.data.id, config())).toMatchObject({
      ok: true,
      data: { gazettePublication: "Publish", gazetteDetails: [], gazetteWithheld: [] }
    });
  });

  it("should create a Customise case, store its ticks and report what is withheld", async () => {
    const created = await createCase({ ...BASE, gazettePublication: "Customise", gazetteDetails: [1, 4] }, config());
    if (!created.ok) throw new Error("create failed");

    const detail = await getCase(created.data.id, config());
    expect(detail).toMatchObject({ ok: true, data: { publishToLondonGazette: true, gazettePublication: "Customise", gazetteDetails: [1, 4] } });
    if (!detail.ok) throw new Error("read failed");
    expect(detail.data.gazetteWithheld).toHaveLength(25);
    expect(detail.data.gazetteWithheld).not.toContain("displayReference");
  });

  it("should refuse an empty Customise, an unknown code and a contradicting boolean on create, writing nothing", async () => {
    expect(await createCase({ ...BASE, gazettePublication: "Customise", gazetteDetails: [] }, config())).toMatchObject({
      ok: false,
      error: { kind: "validation", fieldErrors: expect.anything() }
    });
    expect(await createCase({ ...BASE, gazettePublication: "Customise", gazetteDetails: [99] }, config())).toMatchObject({ ok: false });
    expect(await createCase({ ...BASE, gazettePublication: "Publish", publishToLondonGazette: false }, config())).toMatchObject({ ok: false });

    const list = await listCases({ filter: "all" }, config());
    expect(list).toMatchObject({ ok: true, data: { total: 0 } });
  });

  it("should patch from Customise to Publish, clearing the ticks, and to Do not publish, clearing the notice date", async () => {
    const created = await createCase(
      { ...BASE, gazettePublication: "Customise", gazetteDetails: [1], dateNoticeSentToLondonGazette: new Date("2026-04-01T00:00:00Z") },
      config()
    );
    if (!created.ok) throw new Error("create failed");

    const published = await patchCase(created.data.id, { gazettePublication: "Publish" }, config());
    expect(published).toMatchObject({ ok: true, data: { gazettePublication: "Publish", gazetteDetails: [], publishToLondonGazette: true } });

    const withheld = await patchCase(created.data.id, { gazettePublication: "DoNotPublish" }, config());
    expect(withheld).toMatchObject({
      ok: true,
      data: { gazettePublication: "DoNotPublish", publishToLondonGazette: false, dateNoticeSentToLondonGazette: null }
    });
  });

  it("should refuse a patch that contradicts itself and leave the case as it was", async () => {
    const created = await createCase(BASE, config());
    if (!created.ok) throw new Error("create failed");

    const refused = await patchCase(created.data.id, { gazettePublication: "DoNotPublish", publishToLondonGazette: true }, config());

    expect(refused).toMatchObject({ ok: false, error: { kind: "validation" } });
    expect(await getCase(created.data.id, config())).toMatchObject({ ok: true, data: { gazettePublication: "Publish" } });
  });

  it("should show a transgender minor's four names withheld with no Customise, and keep Customise ticks off them", async () => {
    const created = await createCase({ ...BASE, type: "MinorTransgender", gazettePublication: "Customise", gazetteDetails: [1, 5, 7] }, config());
    if (!created.ok) throw new Error("create failed");

    expect(created.data.gazetteDetails).toEqual([1, 7]);
    const detail = await getCase(created.data.id, config());
    if (!detail.ok) throw new Error("read failed");
    expect(detail.data.gazetteWithheld).toEqual(expect.arrayContaining(NEVER_PUBLISHED_FOR_TRANSGENDER_MINOR));
  });

  it("should carry the choice on the list rows, and keep a Customise case on the ready list", async () => {
    const created = await createCase(
      { ...BASE, gazettePublication: "Customise", gazetteDetails: [1], dateEnroled: new Date("2026-03-10T00:00:00Z") },
      config()
    );
    if (!created.ok) throw new Error("create failed");

    const ready = await listCases({ filter: "readyForPublication" }, config());
    expect(ready).toMatchObject({ ok: true, data: { cases: [{ id: created.data.id, gazettePublication: "Customise" }] } });
  });

  it("should let a false publishToLondonGazette win over ticks sent beside it, as api's gate does", async () => {
    const created = await createCase({ ...BASE, gazettePublication: "Customise", gazetteDetails: [1, 7] }, config());
    if (!created.ok) throw new Error("create failed");

    const patched = await patchCase(created.data.id, { publishToLondonGazette: false, gazetteDetails: [1] }, config());

    expect(patched).toMatchObject({ ok: true, data: { gazettePublication: "DoNotPublish", gazetteDetails: [] } });
  });

  it("should seed a case by its choice, tidying its ticks and refusing nothing", async () => {
    const seeded = mock.seed({ gazettePublication: "Customise", gazetteDetails: [3, 3, 99] } as never);

    expect(await getCase(seeded.id, config())).toMatchObject({ ok: true, data: { gazettePublication: "Customise", gazetteDetails: [3] } });
  });
});
