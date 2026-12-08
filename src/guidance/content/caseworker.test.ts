import { describe, expect, it } from "vitest";
import { contentProblems } from "../guide.js";
import { CASEWORKER_GUIDES } from "./caseworker.js";
import { GUIDES } from "./index.js";

const DRAFT_PAGES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("guidance/content/caseworker", () => {
  it("should have exactly one guide for every page of the caseworker drafts", () => {
    // Arrange
    const orders = CASEWORKER_GUIDES.map((guide) => guide.order).sort((a, b) => a - b);

    // Act and Assert
    expect(orders).toEqual(DRAFT_PAGES);
  });

  it("should give every steps block at least two steps", () => {
    // Arrange
    const steps = CASEWORKER_GUIDES.flatMap((guide) =>
      guide.blocks.flatMap((block) => (block.kind === "steps" ? [{ slug: guide.slug, count: block.items.length }] : []))
    );

    // Act
    const short = steps.filter(({ count }) => count < 2);

    // Assert
    expect(steps.length).toBeGreaterThan(0);
    expect(short).toEqual([]);
  });

  it("should be open to every member of staff, with no capability and no judicial guide", () => {
    // Act
    const gated = CASEWORKER_GUIDES.filter((guide) => guide.audience !== "staff" || guide.requires !== undefined);

    // Assert
    expect(gated).toEqual([]);
  });

  it("should give every guide at least one place that links to it", () => {
    expect(CASEWORKER_GUIDES.filter((guide) => guide.contexts.length === 0)).toEqual([]);
  });

  it("should tag as provisional the guides holding rules the business has not approved", () => {
    // Act
    const provisional = CASEWORKER_GUIDES.filter((guide) => guide.provisional === true).map((guide) => guide.slug);

    // Assert: the B1 document and return lists, and the referral criteria the service does not check
    expect(provisional).toEqual(["checking-a-new-application", "when-a-case-needs-a-master"]);
  });

  it("should mark the citizen-route and paper-creation instructions as available in AAT only", () => {
    // Arrange
    const checking = CASEWORKER_GUIDES.find((guide) => guide.slug === "checking-a-new-application");

    // Act
    const aatOnly = checking?.blocks.filter((block) => block.availability === "aat-only").map((block) => (block.kind === "paragraph" ? block.text : ""));

    // Assert
    expect(aatOnly?.some((text) => text.startsWith("Applications from the online service"))).toBe(true);
    expect(aatOnly?.some((text) => text.includes("create the case from New application"))).toBe(true);
  });

  it("should name every other guide it points to by a title that exists", () => {
    // Arrange
    const titles = new Set(GUIDES.map((guide) => guide.title));
    const pointers = CASEWORKER_GUIDES.flatMap((guide) =>
      guide.blocks.flatMap((block) => {
        const texts = "text" in block ? [block.text] : "items" in block ? [...block.items] : [];
        return texts.flatMap((text) => [...text.matchAll(/\b(?:see|go to|in) ((?:[A-Z][a-z]+)(?: [a-z]+)+)[).]/g)].map((match) => match[1]));
      })
    );

    // Act
    const unknown = pointers.filter((title) => !titles.has(title) && /^(Returning|Raising|Enrolling|Checking|Asking)/.test(title));

    // Assert
    expect(pointers.length).toBeGreaterThan(0);
    expect(unknown).toEqual([]);
  });

  it("should carry no open business question markers or other forbidden text", () => {
    expect(contentProblems(CASEWORKER_GUIDES)).toEqual([]);
  });
});
