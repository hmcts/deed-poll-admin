import { describe, expect, it } from "vitest";
import { NOT_RECORDED } from "./case-header.js";
import { formatValue, NOT_PROVIDED } from "./detail-view.js";
import { FIELD_BY_NAME } from "./form-fields.js";
import { buildCaseList, CASE_LIST_COLUMNS, WAITING_COLUMN_LABEL } from "./list-view.js";

const record = {
  id: "case-1",
  displayReference: "KBDP2026-00001",
  privacy: "Normal" as const,
  dateReceived: new Date("2026-03-01T00:00:00.000Z"),
  type: "Adult" as const,
  state: "Received" as const,
  newForename: "Ada",
  newSurname: "Lovelace"
};

describe("deed-poll/list-view", () => {
  it.each([
    [true, true],
    [false, false],
    [null, false],
    [undefined, false]
  ])("carries api's publicationChangesDirected %s as %s", (sent, expected) => {
    const row = buildCaseList([{ ...record, publicationChangesDirected: sent }])[0];

    expect(row.publicationChangesDirected).toBe(expected);
  });

  it.each([
    ["Customise", true],
    ["Publish", false],
    ["DoNotPublish", false],
    [null, false],
    [undefined, false]
  ])("marks a row customised only when api's summary says Customise (%s)", (sent, expected) => {
    expect(buildCaseList([{ ...record, gazettePublication: sent }])[0].isCustomisedPublication).toBe(expected);
  });

  it("formats a date as GOV.UK style, not ISO", () => {
    expect(buildCaseList([record])[0].dateReceived).toBe("1 March 2026");
  });

  it("formats dates in UTC, so a case does not appear received a day early", () => {
    const row = buildCaseList([{ ...record, dateReceived: new Date("2026-01-01T00:00:00.000Z") }])[0];

    expect(row.dateReceived).toBe("1 January 2026");
  });

  it("labels enums with their human text rather than the enum member", () => {
    const row = buildCaseList([{ ...record, type: "DeedOfRelinquishment", state: "AwaitingFurtherDocs" }])[0];

    expect(row.type).toBe("Deed of Relinquishment");
    expect(row.state).toBe("Awaiting Further Docs/Info");
  });

  it("uses the same labels the detail page uses, by going through the shared field metadata", () => {
    // A second formatter here would be a second opinion about what a Type is called. Asserted
    // against formatValue directly so the two cannot diverge without this failing.
    const row = buildCaseList([record])[0];

    expect(row.type).toBe(formatValue(FIELD_BY_NAME.type, record.type));
    expect(row.state).toBe(formatValue(FIELD_BY_NAME.state, record.state));
    expect(row.privacy).toBe(formatValue(FIELD_BY_NAME.privacy, record.privacy));
  });

  it("keeps the reference verbatim rather than reformatting a display string", () => {
    expect(buildCaseList([record])[0].reference).toBe("KBDP2026-00001");
  });

  it("shows the placeholder for a case with no reference, which the schema permits", () => {
    // createDeedPoll always allocates one, but displayReference is nullable — a seeded or imported
    // row need not have it, and a reference-less case showing as such is the honest rendering.
    const row = buildCaseList([{ ...record, displayReference: null }])[0];

    expect(row.reference).toBe(NOT_PROVIDED);
    expect(row.id).toBe("case-1");
  });

  it("flags a private case separately from its label, so colour is not the only signal", () => {
    const priv = buildCaseList([{ ...record, privacy: "Private" }])[0];
    const norm = buildCaseList([record])[0];

    expect(priv.isPrivate).toBe(true);
    expect(priv.privacy.length).toBeGreaterThan(0);
    expect(norm.isPrivate).toBe(false);
  });

  it("shows the placeholder for an unset date rather than an empty cell", () => {
    expect(buildCaseList([{ ...record, dateReceived: null }])[0].dateReceived).toBe(NOT_PROVIDED);
  });

  it("shows the placeholder for an unset forename", () => {
    expect(buildCaseList([{ ...record, newForename: null }])[0].newForename).toBe(NOT_PROVIDED);
  });

  it("shows the surname the search may have matched on, beside the forename", () => {
    // Plan 12's decision 6: a q of "Smith" matching newSurname must be able to show the surname it
    // matched, or the results are a table of forenames with the reason for each row off screen.
    expect(buildCaseList([record])[0].newSurname).toBe("Lovelace");
  });

  it("shows the placeholder for a case with no surname, which api permits", () => {
    expect(buildCaseList([{ ...record, newSurname: null }])[0].newSurname).toBe(NOT_PROVIDED);
  });

  it("offers a sortable header for the surname column, since api orders by it", () => {
    expect(CASE_LIST_COLUMNS.find((column) => column.sort === "newSurname")?.label).toBe("New surname");
  });

  it("carries the id so the reference can link to the case", () => {
    expect(buildCaseList([record])[0].id).toBe("case-1");
  });

  it("returns an empty array for no cases, so the page renders its own empty state", () => {
    expect(buildCaseList([])).toEqual([]);
  });

  it("preserves the order it was given, since the domain decides the sort", () => {
    const rows = buildCaseList([record, { ...record, id: "case-2", displayReference: "KBDP2026-00002" }]);

    expect(rows.map((r) => r.id)).toEqual(["case-1", "case-2"]);
  });

  it("has a sortable heading for every cell in a row that one of the table's own columns shows", () => {
    // Guards the pairing the module comment claims: headings and cells are defined together, so a
    // column added to one must be added to the other. `waiting` is excluded because it is the one cell
    // with no entry in CASE_LIST_COLUMNS — see the test below, which is the other half of this pair.
    const row = buildCaseList([record])[0];
    const cells = Object.keys(row).filter(
      (k) => k !== "id" && k !== "isPrivate" && k !== "waiting" && k !== "publicationChangesDirected" && k !== "isCustomisedPublication"
    );

    expect(cells).toHaveLength(CASE_LIST_COLUMNS.length);
  });

  /**
   * The awaiting-confirmation tab's own column — `notify-3b` decision 4.
   *
   * The cell is built on every row because api publishes the value on every row; which tab shows the column is
   * the page's decision, so what this file owns is the wording of the cell and the fact that it is not sortable.
   */
  describe("the waiting column", () => {
    it("is not one of the sortable columns, so api's longest-waiting order cannot be replaced from a header", () => {
      // An ascending sort on the date the applicant was asked is DESCENDING by the number in the cell, so a
      // header here would carry an aria-sort that contradicts the column it labels — and it would replace the
      // one order the worklist exists to present.
      expect(CASE_LIST_COLUMNS.map((column) => column.sort)).not.toContain("awaitingConfirmationSince");
      expect(CASE_LIST_COLUMNS.map((column) => column.label)).not.toContain(WAITING_COLUMN_LABEL);
    });

    it("renders api's day count rather than recomputing one", () => {
      expect(buildCaseList([{ ...record, daysAwaitingConfirmation: 14 }])[0].waiting).toBe("14 days");
    });

    it("says one day in the singular, since '1 days' is not English", () => {
      expect(buildCaseList([{ ...record, daysAwaitingConfirmation: 1 }])[0].waiting).toBe("1 day");
    });

    it("says today for day zero, which is what api publishes on the day the email was sent", () => {
      // "0 days" leaves a caseworker to work out whether it means no wait or not counted.
      expect(buildCaseList([{ ...record, daysAwaitingConfirmation: 0 }])[0].waiting).toBe("Today");
    });

    it("says the wait was not recorded when api counted none, rather than claiming a zero-day wait", () => {
      // Null is the ordinary value on every other tab, and on this one it is a disagreement between api's
      // filter and its own projection. Either way it is not "the applicant has been waiting no time".
      expect(buildCaseList([record])[0].waiting).toBe(NOT_RECORDED);
      expect(buildCaseList([{ ...record, daysAwaitingConfirmation: null }])[0].waiting).toBe(NOT_RECORDED);
    });
  });

  it("resolves every column name it formats against the shared field metadata", () => {
    // If a name were absent, format() would fall back to String() and quietly lose the label or
    // date formatting for that column.
    for (const name of ["privacy", "dateReceived", "type", "state", "newForename", "newSurname"]) {
      expect(FIELD_BY_NAME[name], `${name} is not on any form tab`).toBeDefined();
    }
  });
});
