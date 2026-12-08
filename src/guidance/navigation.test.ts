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

const STAFF_GUIDES = vi.hoisted((): Guide[] => [
  {
    slug: "add-a-document",
    title: "Add a document",
    summary: "Upload a document.",
    audience: "staff",
    contexts: ["case-documents"],
    order: 1,
    blocks: [{ kind: "paragraph", text: "Choose Upload." }]
  },
  {
    slug: "delete-a-document",
    title: "Delete a document",
    summary: "Remove a document.",
    audience: "staff",
    contexts: ["case-documents"],
    order: 2,
    blocks: [{ kind: "paragraph", text: "Choose Delete." }]
  },
  {
    slug: "change-settings",
    title: "Change settings",
    summary: "Change the process.",
    audience: "staff",
    requires: "MANAGE_PROCESS_CONFIG" as Guide["requires"],
    contexts: ["settings"],
    order: 15,
    blocks: [{ kind: "paragraph", text: "Save each section." }]
  }
]);

vi.mock("./content/index.js", () => ({ GUIDES: [...STAFF_GUIDES, MASTER_GUIDE] }));

function locals(path: string, options: PageRequestOptions) {
  const res = pageResponse();
  const next = vi.fn();

  guidanceNavigationLocals()(Object.assign(pageRequest(options), { path }), res, next);

  expect(next).toHaveBeenCalledWith();
  return res.locals;
}

describe("guidanceNavigationLocals", () => {
  it("should give a user with a guide to read the Guidance link", () => {
    expect(locals("/judicial/referrals/mine", { persona: "judge" }).guidanceNav).toEqual({ href: "/guidance", text: "Guidance", isCurrent: false });
  });

  it.each(["/guidance", "/guidance/give-a-direction"])("should mark the link current on %s", (path) => {
    expect(locals(path, { persona: "judge" }).guidanceNav).toMatchObject({ isCurrent: true });
  });

  it("should not mark a path that only starts with the same letters as current", () => {
    expect(locals("/guidance-other", { persona: "judge" }).guidanceNav).toMatchObject({ isCurrent: false });
  });

  it("should give no link to a user with no guide to read, so nobody is sent to an empty list", () => {
    expect(locals("/", { persona: "none" }).guidanceNav).toBeUndefined();
  });

  it("should give no link to an anonymous visitor on a public page", () => {
    expect(locals("/signed-out", { signedIn: false }).guidanceNav).toBeUndefined();
  });

  describe("the contextual help links", () => {
    it("should give each place the guides this user may read there, named after the section, in list order", () => {
      const help = locals("/deed-polls/case-1", { persona: "caseworker" }).guidanceHelp;

      expect(help).toEqual({
        "case-documents": {
          label: "Help with supporting documents",
          newTabText: "(opens in new tab)",
          guides: [
            { href: "/guidance/add-a-document", title: "Add a document" },
            { href: "/guidance/delete-a-document", title: "Delete a document" }
          ]
        }
      });
    });

    it("should give each place's links the page they are on, to return to, when it is one a guide accepts", () => {
      const res = pageResponse();
      guidanceNavigationLocals()(
        Object.assign(pageRequest({ persona: "caseworker", originalUrl: "/deed-polls/case-1?saved=1" }), { path: "/deed-polls/case-1" }),
        res,
        vi.fn()
      );

      expect(res.locals.guidanceHelp).toHaveProperty(["case-documents", "returnTo"], "/deed-polls/case-1");
      expect(locals("/", { persona: "caseworker" }).guidanceHelp).not.toHaveProperty(["case-documents", "returnTo"]);
    });

    it("should give a Delivery Manager the settings help that a Caseworker is not given", () => {
      expect(locals("/deed-polls/settings", { persona: "deliveryManager" }).guidanceHelp).toHaveProperty("settings.label", "Help with service settings");
      expect(locals("/deed-polls/settings", { persona: "teamLeader" }).guidanceHelp).not.toHaveProperty("settings");
    });

    it("should give a judge only the Master's places", () => {
      expect(Object.keys(locals("/judicial/referrals/mine", { persona: "judge" }).guidanceHelp)).toEqual(["direction"]);
    });

    it("should give no help links to a user with no guide or an anonymous visitor", () => {
      expect(locals("/", { persona: "none" }).guidanceHelp).toBeUndefined();
      expect(locals("/signed-out", { signedIn: false }).guidanceHelp).toBeUndefined();
    });
  });
});
