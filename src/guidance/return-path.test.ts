import { describe, expect, it } from "vitest";
import { currentPath, returnPath, withReturn } from "./return-path.js";

describe("returnPath", () => {
  it.each([
    "/deed-polls/2b7c9c1e-4f0a-4c55-9d2e-0f6b3e9a1c11",
    "/deed-polls/case-1#referrals",
    "/deed-polls/case-1/referrals/ref-9",
    "/deed-polls/gazette",
    "/judicial/referrals/mine"
  ])("should accept %s, a page in an area that links to guidance", (value) => {
    expect(returnPath(value)).toBe(value);
  });

  it.each([
    ["another site", "https://example.com/deed-polls"],
    ["a scheme-relative address", "//example.com/deed-polls"],
    ["a backslash", "/deed-polls\\..\\example.com"],
    ["a path outside the two areas", "/logout"],
    ["a path that only starts with the area's letters", "/deed-polls-other"],
    ["a query", "/deed-polls?state=Received"],
    ["a dot segment", "/deed-polls/../logout"],
    ["an empty segment", "/deed-polls//case-1"],
    ["a script", "javascript:alert(1)"],
    ["an overlong path", `/deed-polls/${"a".repeat(200)}`],
    ["a repeated query parameter", ["/deed-polls/case-1", "/deed-polls/case-2"]],
    ["nothing", undefined]
  ])("should refuse %s", (_case, value) => {
    expect(returnPath(value)).toBeNull();
  });
});

describe("withReturn", () => {
  it("should carry an accepted place, encoded, and leave the address alone otherwise", () => {
    expect(withReturn("/guidance/enrolling", "/deed-polls/case-1")).toBe("/guidance/enrolling?from=%2Fdeed-polls%2Fcase-1");
    expect(withReturn("/guidance/enrolling", "/")).toBe("/guidance/enrolling");
    expect(withReturn("/guidance/enrolling", undefined)).toBe("/guidance/enrolling");
  });
});

describe("currentPath", () => {
  it("should drop the query", () => {
    expect(currentPath({ originalUrl: "/deed-polls/gazette?sent=1" })).toBe("/deed-polls/gazette");
  });
});
