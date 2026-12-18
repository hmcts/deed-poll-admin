import { describe, expect, it } from "vitest";
import { cy, en } from "./content.js";
import { citizenRequestPanel } from "./panel.js";

const ASKED = { citizenConsiderations: ["NonPublication"], citizenConsiderationDetails: "Safety" } as never;

describe("citizenRequestPanel", () => {
  it("should return null when the applicant asked for nothing", () => {
    const panel = citizenRequestPanel({ citizenConsiderations: [] } as never, "en", null);

    expect(panel).toBeNull();
  });

  it("should use the English copy and pass the refer link through", () => {
    const panel = citizenRequestPanel(ASKED, undefined, "/deed-polls/1/referrals/new");

    expect(panel?.content).toBe(en);
    expect(panel?.referHref).toBe("/deed-polls/1/referrals/new");
  });

  it("should use the Welsh copy when the locale is cy", () => {
    const panel = citizenRequestPanel(ASKED, "cy", null);

    expect(panel?.content).toBe(cy);
  });
});
