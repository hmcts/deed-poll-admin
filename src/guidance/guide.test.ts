import { describe, expect, it } from "vitest";
import { GUIDES } from "./content/index.js";
import { contentProblems, type Guide, type GuideBlock, type GuideContext } from "./guide.js";

const guide = (slug: string, overrides: Partial<Guide> = {}): Guide => ({
  slug,
  title: "Raise a referral",
  summary: "When and how to refer an application to a Master.",
  audience: "staff",
  contexts: ["case-referrals"],
  order: 1,
  blocks: [{ kind: "paragraph", text: "Open the case." }],
  ...overrides
});

const withBlock = (block: GuideBlock) => [guide("a-guide", { blocks: [block] })];

describe("guidance/guide contentProblems", () => {
  it("should find nothing wrong with the shipped content", () => {
    expect(contentProblems(GUIDES)).toEqual([]);
  });

  it("should find nothing wrong with a sound guide of every block kind", () => {
    // Arrange
    const guides = [
      guide("every-block", {
        blocks: [
          { kind: "heading", text: "Before you start" },
          { kind: "paragraph", text: "Read this first." },
          { kind: "list", items: ["One", "Two"] },
          { kind: "steps", items: ["Open the case", "Select Referrals"] },
          { kind: "table", caption: "States", head: ["State", "Meaning"], rows: [["Returned", "Sent back"]] },
          { kind: "callout", variant: "warning", text: "This cannot be undone." }
        ]
      })
    ];

    // Act
    const problems = contentProblems(guides);

    // Assert
    expect(problems).toEqual([]);
  });

  it("should refuse two guides with one slug", () => {
    expect(contentProblems([guide("same"), guide("other"), guide("same")])).toEqual(["same: duplicate slug"]);
  });

  it.each(["Upper", "with space", "trailing-", "-leading", "double--hyphen", "", "../up", "a/b"])(
    "should refuse the slug %j, which is not safe as one path segment",
    (slug) => {
      expect(contentProblems([guide(slug)])).toEqual([`${slug}: slug is not lower-case words joined by hyphens`]);
    }
  );

  it("should refuse a context the closed list does not name", () => {
    // Arrange: content typed loosely enough to reach here, as a cast or a JSON import could
    const guides = [guide("a-guide", { contexts: ["case-referrals", "case-nowhere" as GuideContext] })];

    // Act
    const problems = contentProblems(guides);

    // Assert
    expect(problems).toEqual(["a-guide: unknown context case-nowhere"]);
  });

  it("should refuse a table row whose width is not the head's", () => {
    // Arrange
    const guides = withBlock({ kind: "table", head: ["State", "Meaning"], rows: [["Returned", "Sent back"], ["Enrolled"], ["A", "B", "C"]] });

    // Act
    const problems = contentProblems(guides);

    // Assert
    expect(problems).toEqual(["a-guide: table row 2 has 1 cells, not 2", "a-guide: table row 3 has 3 cells, not 2"]);
  });

  it.each([
    ["an unresolved [CONFIRM] marker", "Check the list [CONFIRM] with the owner."],
    ["an unresolved [CONFIRM] marker", "lower case [confirm] too"],
    ["an @", "Email someone@example.org"],
    ["a link (http)", "See https://example.org"],
    ["a link (http)", "HTTP://EXAMPLE.ORG"]
  ])("should refuse text containing %s", (reason, text) => {
    expect(contentProblems(withBlock({ kind: "paragraph", text }))).toEqual([`a-guide: contains ${reason}`]);
  });

  it.each<[string, GuideBlock | Partial<Guide>]>([
    ["title", { title: "Ask @someone" }],
    ["summary", { summary: "Ask @someone" }],
    ["heading", { kind: "heading", text: "Ask @someone" }],
    ["callout", { kind: "callout", variant: "inset", text: "Ask @someone" }],
    ["list item", { kind: "list", items: ["Fine", "Ask @someone"] }],
    ["step", { kind: "steps", items: ["Fine", "Ask @someone"] }],
    ["table caption", { kind: "table", caption: "Ask @someone", head: ["A"], rows: [] }],
    ["table head", { kind: "table", head: ["Ask @someone"], rows: [] }],
    ["table cell", { kind: "table", head: ["A"], rows: [["Ask @someone"]] }]
  ])("should check the text of every %s", (_where, part) => {
    // Arrange
    const guides = "kind" in part ? withBlock(part as GuideBlock) : [guide("a-guide", part)];

    // Act
    const problems = contentProblems(guides);

    // Assert
    expect(problems).toEqual(["a-guide: contains an @"]);
  });
});
