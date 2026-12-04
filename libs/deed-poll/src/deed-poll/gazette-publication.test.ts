import { describe, expect, it } from "vitest";
import { buildDetailTabs } from "./detail-view.js";
import { buildEditView, tabFor } from "./edit-view.js";
import { EDITABLE_FIELDS, FORM_TABS } from "./form-fields.js";
import { buildUpdatePatch } from "./form-payload.js";
import { collectFormErrors } from "./form-validation.js";
import { buildGazetteWithheld, GAZETTE_DETAILS_EMPTY, gazetteDetailGroups } from "./gazette-publication.js";

const ENROLMENT = tabFor("enrolment");
const FIELDS = ENROLMENT.sections.flatMap((section) => section.fields);
const CTX = { isAdmin: false };

function offered(type: string, ticked: number[] = []): number[] {
  return gazetteDetailGroups(type, ticked).flatMap((group) => group.options.map((option) => Number(option.value)));
}

function revealOf(record: Record<string, unknown>, submitted?: Record<string, unknown>) {
  const view = buildEditView(record, ENROLMENT, CTX, submitted);
  const field = view.sections.flatMap((section) => section.fields).find((f) => f.name === "gazettePublication");
  return field;
}

describe("deed-poll/gazette-publication", () => {
  describe("which details are offered for a type", () => {
    it("should offer all 27 for an adult", () => {
      expect(offered("Adult")).toHaveLength(27);
      expect(offered("AdultTransgender")).toHaveLength(27);
    });

    it("should omit marital status and the applicant's address for a minor (api's GazettePublicationRule is the source)", () => {
      const codes = offered("Minor");

      for (const code of [11, 15, 16, 17, 18, 19]) expect(codes).not.toContain(code);
      expect(codes).toContain(27);
      expect(codes).toContain(5);
      expect(codes).toHaveLength(21);
    });

    it("should also omit the four first and middle names for a transgender minor", () => {
      const codes = offered("MinorTransgender");

      for (const code of [5, 6, 8, 9, 11, 15, 16, 17, 18, 19]) expect(codes).not.toContain(code);
      expect(codes).toContain(7);
      expect(codes).toContain(10);
    });

    it("should list the details under the business's headings, with email first under the applicant's", () => {
      const groups = gazetteDetailGroups("Adult", []);

      expect(groups.map((group) => group.heading)).toEqual([
        null,
        "Names",
        "Applicant address and contact details",
        "Nationality",
        "Representative address and contact details"
      ]);
      expect(groups[2].options[0].text).toBe("Email");
    });
  });

  describe("the Enrolment tab's fields", () => {
    it("should sit the choice under Days received to enrolled", () => {
      expect(FIELDS.map((field) => field.name)).toEqual([
        "dateEnroled",
        "daysReceivedToEnroled",
        "gazettePublication",
        "gazetteDetails",
        "dateNoticeSentToLondonGazette"
      ]);
    });

    it("should not post publishToLondonGazette from any tab, because api refuses a contradicting pair", () => {
      expect(EDITABLE_FIELDS.map((field) => field.name)).not.toContain("publishToLondonGazette");
      for (const tab of FORM_TABS) {
        const fields = tab.sections.flatMap((section) => section.fields);
        expect(Object.keys(buildUpdatePatch({ publishToLondonGazette: "true" }, fields))).not.toContain("publishToLondonGazette");
      }
    });
  });

  describe("the view model", () => {
    it("should check the radio and the ticks from the stored values", () => {
      const field = revealOf({ type: "Adult", gazettePublication: "Customise", gazetteDetails: [1, 7] });

      expect(field?.options.filter((option) => option.checked).map((option) => option.value)).toEqual(["Customise"]);
      const ticked = field?.reveal?.groups.flatMap((group) => group.options).filter((option) => option.checked);
      expect(ticked?.map((option) => option.value)).toEqual(["1", "7"]);
    });

    it("should say a transgender minor's first names are never published", () => {
      expect(revealOf({ type: "MinorTransgender", gazettePublication: "Publish", gazetteDetails: [] })?.reveal?.transgenderMinor).toBe(true);
      expect(revealOf({ type: "Minor", gazettePublication: "Publish", gazetteDetails: [] })?.reveal?.transgenderMinor).toBe(false);
    });

    it("should redraw exactly what was submitted when a save is refused", () => {
      const field = revealOf({ type: "Adult", gazettePublication: "Publish", gazetteDetails: [] }, { gazettePublication: "Customise", gazetteDetails: ["3"] });

      expect(field?.options.find((option) => option.checked)?.value).toBe("Customise");
      expect(
        field?.reveal?.groups
          .flatMap((group) => group.options)
          .filter((o) => o.checked)
          .map((o) => o.value)
      ).toEqual(["3"]);
    });

    it("should redraw from the stored record when the submitted choice is one the form could not have sent", () => {
      const field = revealOf({ type: "Adult", gazettePublication: "Publish", gazetteDetails: [] }, { gazettePublication: "Everything" });

      expect(field?.options.find((option) => option.checked)?.value).toBe("Publish");
    });

    it("should hide the notice date for Do not publish and show it otherwise", () => {
      const rule = (choice: string) =>
        buildEditView({ type: "Adult", gazettePublication: choice }, ENROLMENT, CTX)
          .sections.flatMap((section) => section.fields)
          .find((field) => field.name === "dateNoticeSentToLondonGazette")?.rule.visible;

      expect(rule("DoNotPublish")).toBe(false);
      expect(rule("Publish")).toBe(true);
      expect(rule("Customise")).toBe(true);
    });
  });

  describe("validation and the patch", () => {
    it("should refuse Customise with nothing ticked on the ticks, in api's sentence", () => {
      const errors = collectFormErrors({ gazettePublication: "Customise" }, FIELDS);

      expect(errors).toEqual([{ field: "gazetteDetails", message: GAZETTE_DETAILS_EMPTY }]);
    });

    it("should accept Customise with a tick", () => {
      expect(collectFormErrors({ gazettePublication: "Customise", gazetteDetails: "3" }, FIELDS)).toEqual([]);
    });

    it("should refuse an unknown choice, an unknown code and a repeated tick without calling them empty", () => {
      expect(collectFormErrors({ gazettePublication: "Everything" }, FIELDS).map((e) => e.field)).toEqual(["gazettePublication"]);
      expect(collectFormErrors({ gazettePublication: "Customise", gazetteDetails: "28" }, FIELDS).map((e) => e.field)).toEqual(["gazetteDetails"]);
      expect(collectFormErrors({ gazettePublication: "Customise", gazetteDetails: ["3", "3"] }, FIELDS)[0].message).not.toBe(GAZETTE_DETAILS_EMPTY);
    });

    it("should send the ticks as numbers with Customise", () => {
      expect(buildUpdatePatch({ gazettePublication: "Customise", gazetteDetails: ["3", "7"] }, FIELDS)).toEqual({
        gazettePublication: "Customise",
        gazetteDetails: [3, 7]
      });
    });

    it("should send the choice alone for Publish and Do not publish, because api clears the ticks", () => {
      expect(buildUpdatePatch({ gazettePublication: "Publish" }, FIELDS)).toEqual({ gazettePublication: "Publish" });
      expect(buildUpdatePatch({ gazettePublication: "DoNotPublish", gazetteDetails: ["3"] }, FIELDS)).toEqual({ gazettePublication: "DoNotPublish" });
    });

    it("should leave the choice out of the patch when it was not submitted", () => {
      expect(buildUpdatePatch({}, FIELDS)).toEqual({});
    });
  });

  describe("the read-only view", () => {
    const rows = (record: Record<string, unknown>) =>
      buildDetailTabs(record, {}, { tabs: { enrolment: true, return: true } } as never)
        .find((tab) => tab.id === "enrolment")
        ?.sections.flatMap((section) => section.rows);

    it("should show the choice by its label and the ticked details only under Customise", () => {
      const customised = rows({ gazettePublication: "Customise", gazetteDetails: [1, 7] });

      expect(customised?.find((row) => row.key === "Gazette publication")?.value).toBe("Customise publication in The Gazette");
      expect(customised?.find((row) => row.key === "Details to publish in The Gazette")?.value).toBe("Display reference, New surname");
      expect(rows({ gazettePublication: "Publish", gazetteDetails: [] })?.map((row) => row.key)).not.toContain("Details to publish in The Gazette");
    });
  });

  describe("buildGazetteWithheld", () => {
    it("should label api's withheld field names from the catalogue, in api's order", () => {
      expect(buildGazetteWithheld(["newForename", "oldMiddleName"])).toEqual(["New forename", "Old middle name"]);
    });

    it("should say whose address or contact detail it is, since the catalogue labels repeat", () => {
      expect(buildGazetteWithheld(["applicantPostcode", "representativePostcode", "representativeName"])).toEqual([
        "Applicant: Postcode",
        "Representative: Postcode",
        "Representative: Name"
      ]);
    });

    it("should keep a name the catalogue does not know rather than drop it", () => {
      expect(buildGazetteWithheld(["somethingNew"])).toEqual(["somethingNew"]);
    });

    it("should be empty when nothing is withheld", () => {
      expect(buildGazetteWithheld([])).toEqual([]);
    });
  });
});
