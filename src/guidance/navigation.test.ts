import { describe, expect, it, vi } from "vitest";
import { type PageRequestOptions, pageRequest, pageResponse } from "../express-doubles.js";
import type { Guide } from "./guide.js";
import { guidanceNavigationLocals } from "./navigation.js";

const MASTER_GUIDE = vi.hoisted(
  (): Guide => ({
    slug: "give-a-direction",
    title: "Give a direction",
    summary: "Decide a referral.",
    audience: "judicial",
    contexts: ["direction"],
    order: 16,
    blocks: [{ kind: "paragraph", text: "Choose Approved or Rejected." }]
  })
);

vi.mock("./content/index.js", () => ({ GUIDES: [MASTER_GUIDE] }));

function locals(path: string, options: PageRequestOptions) {
  const res = pageResponse();
  const next = vi.fn();

  guidanceNavigationLocals()(Object.assign(pageRequest(options), { path }), res, next);

  expect(next).toHaveBeenCalledWith();
  return res.locals;
}

describe("guidanceNavigationLocals", () => {
  it("should give a user with a guide to read the Guidance link", () => {
    expect(locals("/judicial/referrals/mine", { persona: "judge" }).guidanceLink).toEqual({ href: "/guidance", text: "Guidance", isCurrent: false });
  });

  it.each(["/guidance", "/guidance/give-a-direction"])("should mark the link current on %s", (path) => {
    expect(locals(path, { persona: "judge" }).guidanceLink).toMatchObject({ isCurrent: true });
  });

  it("should not mark a path that only starts with the same letters as current", () => {
    expect(locals("/guidance-other", { persona: "judge" }).guidanceLink).toMatchObject({ isCurrent: false });
  });

  it("should give no link to a user with no guide to read, so nobody is sent to an empty list", () => {
    expect(locals("/deed-polls", { persona: "caseworker" }).guidanceLink).toBeUndefined();
  });

  it("should give no link to an anonymous visitor on a public page", () => {
    expect(locals("/signed-out", { signedIn: false }).guidanceLink).toBeUndefined();
  });
});
