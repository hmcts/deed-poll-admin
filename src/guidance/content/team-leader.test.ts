import {
  ACCESS_GAZETTE,
  ALLOCATE_REFERRALS,
  type Capability,
  currentUser,
  DELETE_NOTE,
  DELETE_WITNESS,
  MANAGE_SHARED_QUERIES,
  OVERRIDE_PRIVACY,
  REPAIR_CCD,
  VIEW_MANAGEMENT_INFORMATION
} from "@hmcts/deed-poll";
import { describe, expect, it } from "vitest";
import { contentProblems } from "../guide.js";
import { guideFor } from "../registry.js";
import { TEAM_LEADER_GUIDES } from "./team-leader.js";

/** The legacy admin row of the capability table in `CLAUDE.md`: privacy and the rest, but no MI and no Gazette. */
const LEGACY_ADMIN: Capability[] = [OVERRIDE_PRIVACY, DELETE_NOTE, DELETE_WITNESS, MANAGE_SHARED_QUERIES, REPAIR_CCD, ALLOCATE_REFERRALS];
const TEAM_LEADER = currentUser({ staff: true, judicial: false, capabilities: [...LEGACY_ADMIN, VIEW_MANAGEMENT_INFORMATION, ACCESS_GAZETTE] });
const CASEWORKER = currentUser({ staff: true, judicial: false, capabilities: [] });
const JUDGE = currentUser({ staff: false, judicial: true, capabilities: [] });

const requiresBySlug = Object.fromEntries(TEAM_LEADER_GUIDES.map((guide) => [guide.slug, guide.requires]));

describe("guidance/content/team-leader", () => {
  it("should have one guide for each of pages 11 to 14a of the draft", () => {
    expect(TEAM_LEADER_GUIDES.map((guide) => guide.order)).toEqual([11, 12, 13, 14]);
  });

  it("should gate each guide on the capability the CLAUDE.md table gives that task", () => {
    expect(requiresBySlug).toEqual({
      "sending-referrals-to-a-master": ALLOCATE_REFERRALS,
      "sending-notices-to-the-gazette": ACCESS_GAZETTE,
      "checking-the-teams-work": VIEW_MANAGEMENT_INFORMATION,
      "deleting-a-document": undefined
    });
  });

  it("should be staff guides only", () => {
    expect(TEAM_LEADER_GUIDES.filter((guide) => guide.audience !== "staff")).toEqual([]);
  });

  it("should show a Team leader every guide in the file", () => {
    // Act
    const shown = TEAM_LEADER_GUIDES.filter((guide) => guideFor(TEAM_LEADER, guide.slug) !== undefined);

    // Assert
    expect(shown).toHaveLength(TEAM_LEADER_GUIDES.length);
  });

  it("should show a caseworker only the document deletion guide, which needs no capability", () => {
    // Act
    const shown = TEAM_LEADER_GUIDES.filter((guide) => guideFor(CASEWORKER, guide.slug) !== undefined).map((guide) => guide.slug);

    // Assert
    expect(shown).toEqual(["deleting-a-document"]);
  });

  it("should not show the team checks guide to the legacy admin role, which holds privacy but not management information", () => {
    // Arrange
    const legacyAdmin = currentUser({ staff: true, judicial: false, capabilities: LEGACY_ADMIN });

    // Act and Assert
    expect(guideFor(legacyAdmin, "checking-the-teams-work")).toBeUndefined();
    expect(guideFor(legacyAdmin, "sending-referrals-to-a-master")).toBeDefined();
  });

  it("should show a judge none of them", () => {
    expect(TEAM_LEADER_GUIDES.filter((guide) => guideFor(JUDGE, guide.slug) !== undefined)).toEqual([]);
  });

  it("should tag the Gazette and team checks guides provisional, because they hold the B6 and B5 rules", () => {
    expect(TEAM_LEADER_GUIDES.filter((guide) => guide.provisional === true).map((guide) => guide.slug)).toEqual([
      "sending-notices-to-the-gazette",
      "checking-the-teams-work"
    ]);
  });

  it("should list the five Gazette checks and the four workbooks", () => {
    // Arrange
    const gazette = TEAM_LEADER_GUIDES.find((guide) => guide.slug === "sending-notices-to-the-gazette");

    // Act
    const checks = gazette?.blocks.find((block) => block.kind === "list");
    const text = gazette?.blocks.map((block) => ("text" in block ? block.text : "")).join(" ");

    // Assert
    expect(checks?.kind === "list" ? checks.items : []).toHaveLength(5);
    expect(text).toContain("adult referred, adult not referred, minor referred and minor not referred");
  });

  it("should give every steps block at least two steps", () => {
    const short = TEAM_LEADER_GUIDES.flatMap((guide) => guide.blocks).filter((block) => block.kind === "steps" && block.items.length < 2);
    expect(short).toEqual([]);
  });

  it("should carry no open business question markers or other forbidden text", () => {
    expect(contentProblems(TEAM_LEADER_GUIDES)).toEqual([]);
  });
});
