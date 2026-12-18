import { describe, expect, it } from "vitest";
import { buildCitizenRequest } from "./citizen-request.js";

describe("buildCitizenRequest", () => {
  it("should show nothing when the applicant was never asked", () => {
    // Arrange
    const record = { citizenConsiderations: null, citizenConsiderationDetails: null };

    // Act
    const result = buildCitizenRequest(record);

    // Assert
    expect(result).toBeNull();
  });

  it("should show nothing when an api without the fields sends neither", () => {
    expect(buildCitizenRequest({})).toBeNull();
  });

  it("should show nothing when the applicant said there was nothing to consider", () => {
    expect(buildCitizenRequest({ citizenConsiderations: [], citizenConsiderationDetails: null })).toBeNull();
  });

  it.each([
    ["NonPublication", "Non-publication request"],
    ["DomesticAbuse", "Domestic abuse considerations"],
    ["SeparatedOrEstranged", "Separated or estranged"],
    ["DeclarantRequirementsNotMet", "Declarant requirements not met"],
    ["Other", "Other"]
  ] as const)("should label %s in the staff wording", (reason, label) => {
    // Act
    const result = buildCitizenRequest({ citizenConsiderations: [reason], citizenConsiderationDetails: "Synthetic words." });

    // Assert
    expect(result).toEqual({ reasons: [label], detailLines: ["Synthetic words."] });
  });

  it("should keep the reasons in the order api sent them", () => {
    // Act
    const result = buildCitizenRequest({ citizenConsiderations: ["Other", "NonPublication", "DomesticAbuse"], citizenConsiderationDetails: null });

    // Assert
    expect(result?.reasons).toEqual(["Other", "Non-publication request", "Domestic abuse considerations"]);
  });

  it("should split the applicant's words at each line break and drop blank lines", () => {
    // Act
    const result = buildCitizenRequest({
      citizenConsiderations: ["Other"],
      citizenConsiderationDetails: "First line.\r\nSecond line.\n\n  Third line.  \rFourth line."
    });

    // Assert
    expect(result?.detailLines).toEqual(["First line.", "Second line.", "Third line.", "Fourth line."]);
  });

  it("should pass markup characters through as text, leaving the escaping to the template", () => {
    // Act
    const result = buildCitizenRequest({ citizenConsiderations: ["Other"], citizenConsiderationDetails: '<script>alert("x")</script> & more' });

    // Assert
    expect(result?.detailLines).toEqual(['<script>alert("x")</script> & more']);
  });

  it("should give no lines when a reason was ticked without any words", () => {
    expect(buildCitizenRequest({ citizenConsiderations: ["DomesticAbuse"], citizenConsiderationDetails: null })?.detailLines).toEqual([]);
  });
});
