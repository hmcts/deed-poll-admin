import {
  ACCESS_GAZETTE,
  ALLOCATE_REFERRALS,
  currentUser,
  DELETE_APPLICATION,
  MANAGE_PROCESS_CONFIG,
  OVERRIDE_PRIVACY,
  VIEW_MANAGEMENT_INFORMATION
} from "@hmcts/deed-poll";
import { describe, expect, it } from "vitest";
import { contentProblems } from "../guide.js";
import { guideFor, guidesFor } from "../registry.js";
import { DELIVERY_MANAGER_GUIDES } from "./delivery-manager.js";

const TEAM_LEADER_CAPABILITIES = [OVERRIDE_PRIVACY, ALLOCATE_REFERRALS, VIEW_MANAGEMENT_INFORMATION, ACCESS_GAZETTE];
const DELIVERY_MANAGER = currentUser({
  staff: true,
  judicial: false,
  capabilities: [...TEAM_LEADER_CAPABILITIES, MANAGE_PROCESS_CONFIG, DELETE_APPLICATION]
});
const TEAM_LEADER = currentUser({ staff: true, judicial: false, capabilities: TEAM_LEADER_CAPABILITIES });

describe("guidance/content/delivery-manager", () => {
  it("should gate application deletion and Service settings on the Delivery Manager's own capabilities", () => {
    expect(Object.fromEntries(DELIVERY_MANAGER_GUIDES.map((guide) => [guide.slug, guide.requires]))).toEqual({
      "deleting-an-application": DELETE_APPLICATION,
      "service-settings": MANAGE_PROCESS_CONFIG
    });
  });

  it("should show a Delivery Manager both guides", () => {
    expect(DELIVERY_MANAGER_GUIDES.filter((guide) => guideFor(DELIVERY_MANAGER, guide.slug) === undefined)).toEqual([]);
  });

  it("should show a Team leader neither guide", () => {
    expect(DELIVERY_MANAGER_GUIDES.filter((guide) => guideFor(TEAM_LEADER, guide.slug) !== undefined)).toEqual([]);
  });

  it("should list application deletion straight after document deletion", () => {
    // Act
    const slugs = guidesFor(DELIVERY_MANAGER).map((guide) => guide.slug);

    // Assert
    expect(slugs.indexOf("deleting-an-application")).toBe(slugs.indexOf("deleting-a-document") + 1);
  });

  it("should say the end of the grace period is not the end of the deletion", () => {
    // Arrange
    const deletion = DELIVERY_MANAGER_GUIDES.find((guide) => guide.slug === "deleting-an-application");

    // Act
    const warning = deletion?.blocks.find((block) => block.kind === "callout");

    // Assert
    expect(deletion?.provisional).toBe(true);
    expect(warning?.kind === "callout" ? warning.text : "").toContain("does not mean the deletion has finished");
  });

  it("should give every steps block at least two steps", () => {
    const short = DELIVERY_MANAGER_GUIDES.flatMap((guide) => guide.blocks).filter((block) => block.kind === "steps" && block.items.length < 2);
    expect(short).toEqual([]);
  });

  it("should carry no open business question markers or other forbidden text", () => {
    expect(contentProblems(DELIVERY_MANAGER_GUIDES)).toEqual([]);
  });
});
