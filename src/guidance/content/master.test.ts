import { ACCESS_GAZETTE, ALLOCATE_REFERRALS, type Capability, currentUser, VIEW_MANAGEMENT_INFORMATION } from "@hmcts/deed-poll";
import { describe, expect, it } from "vitest";
import { contentProblems } from "../guide.js";
import { guidesFor } from "../registry.js";
import { MASTER_GUIDES } from "./master.js";

const MASTER_SLUGS = MASTER_GUIDES.map((guide) => guide.slug);

const judicialSlugsFor = (staff: boolean, judicial: boolean, capabilities: Capability[] = []) =>
  guidesFor(currentUser({ staff, judicial, capabilities }))
    .map((guide) => guide.slug)
    .filter((slug) => MASTER_SLUGS.includes(slug));

describe("guidance/content/master", () => {
  it("should have one guide for each of pages 16 to 19 of the draft", () => {
    expect(MASTER_GUIDES.map((guide) => guide.order)).toEqual([16, 17, 18, 19]);
  });

  it("should be judicial guides needing no capability", () => {
    expect(MASTER_GUIDES.filter((guide) => guide.audience !== "judicial" || guide.requires !== undefined)).toEqual([]);
  });

  it("should show a judge only the Master guides", () => {
    // Act
    const slugs = guidesFor(currentUser({ staff: false, judicial: true, capabilities: [] })).map((guide) => guide.slug);

    // Assert
    expect(slugs).toEqual(MASTER_SLUGS);
  });

  it("should show the Master guides to a member of staff who also holds the judicial role", () => {
    expect(judicialSlugsFor(true, true)).toEqual(MASTER_SLUGS);
  });

  it("should not show them to staff without the judicial role, whatever capabilities they hold", () => {
    expect(judicialSlugsFor(true, false, [ALLOCATE_REFERRALS, ACCESS_GAZETTE, VIEW_MANAGEMENT_INFORMATION])).toEqual([]);
  });

  it("should not tell a Master the applicant is emailed, because api sends no email on a direction", () => {
    // Act
    const text = MASTER_GUIDES.flatMap((guide) => guide.blocks).map((block) =>
      "text" in block ? block.text : block.kind === "table" ? "" : block.items.join(" ")
    );

    // Assert
    expect(text.join(" ")).not.toMatch(/email/i);
  });

  it("should give every steps block at least two steps", () => {
    const short = MASTER_GUIDES.flatMap((guide) => guide.blocks).filter((block) => block.kind === "steps" && block.items.length < 2);
    expect(short).toEqual([]);
  });

  it("should carry no open business question markers or other forbidden text", () => {
    expect(contentProblems(MASTER_GUIDES)).toEqual([]);
  });
});
