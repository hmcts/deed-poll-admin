import {
  ACCESS_GAZETTE,
  ALLOCATE_REFERRALS,
  type Capability,
  currentUser,
  DELETE_APPLICATION,
  DELETE_NOTE,
  DELETE_WITNESS,
  MANAGE_PROCESS_CONFIG,
  MANAGE_SHARED_QUERIES,
  OVERRIDE_PRIVACY,
  REPAIR_CCD,
  VIEW_MANAGEMENT_INFORMATION
} from "@hmcts/deed-poll";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Guide } from "./guide.js";
import { AAT_ONLY_ENVIRONMENTS, guideFor, guidesFor, guidesForContext } from "./registry.js";

const { fixtures, settings } = vi.hoisted(() => ({ fixtures: [] as Guide[], settings: new Map<string, unknown>() }));

vi.mock("./content/index.js", () => ({ GUIDES: fixtures }));

/** `config` resolves the environment once at import, so it is mocked rather than steered through `process.env`. */
vi.mock("config", () => ({
  default: {
    get: (key: string) => {
      if (!settings.has(key)) throw new Error(`Configuration property "${key}" is not defined`);
      return settings.get(key);
    }
  }
}));

const STAFF_SHARED: Capability[] = [OVERRIDE_PRIVACY, DELETE_NOTE, DELETE_WITNESS, MANAGE_SHARED_QUERIES, REPAIR_CCD];
const TEAM_LEADER: Capability[] = [...STAFF_SHARED, ALLOCATE_REFERRALS, VIEW_MANAGEMENT_INFORMATION, ACCESS_GAZETTE];

/** The capability table in `CLAUDE.md`, restated as `GET /me` answers. */
const USERS = {
  caseworker: currentUser({ staff: true, judicial: false, capabilities: [] }),
  teamLeader: currentUser({ staff: true, judicial: false, capabilities: TEAM_LEADER }),
  deliveryManager: currentUser({ staff: true, judicial: false, capabilities: [...TEAM_LEADER, MANAGE_PROCESS_CONFIG, DELETE_APPLICATION] }),
  judge: currentUser({ staff: false, judicial: true, capabilities: [] }),
  caseworkerJudge: currentUser({ staff: true, judicial: true, capabilities: [] }),
  neither: currentUser({ staff: false, judicial: false, capabilities: [] })
};

const guide = (slug: string, overrides: Partial<Guide> = {}): Guide => ({
  slug,
  title: `Title ${slug}`,
  summary: `Summary ${slug}`,
  audience: "staff",
  contexts: [],
  order: 1,
  blocks: [{ kind: "paragraph", text: `Body ${slug}` }],
  ...overrides
});

const STAFF_GUIDES = [
  guide("documents", { order: 2, contexts: ["case-documents"] }),
  guide("raise-referral", { order: 1, contexts: ["case-referrals", "case-documents"] }),
  guide("send-referrals", { order: 11, requires: ALLOCATE_REFERRALS, contexts: ["referral-queue"] }),
  guide("gazette", { order: 12, requires: ACCESS_GAZETTE, contexts: ["gazette"] }),
  guide("delete-application", { order: 14, requires: DELETE_APPLICATION }),
  guide("settings", { order: 15, requires: MANAGE_PROCESS_CONFIG, contexts: ["settings"] }),
  guide("my-referrals", { order: 16, audience: "judicial", contexts: ["my-referrals"] })
];

const slugs = (guides: Guide[]) => guides.map(({ slug }) => slug);

describe("guidance/registry", () => {
  beforeEach(() => {
    fixtures.splice(0, fixtures.length, ...STAFF_GUIDES);
    settings.clear();
    settings.set("environmentName", "test");
  });

  describe("guidesFor", () => {
    it.each([
      ["caseworker", ["raise-referral", "documents"]],
      ["teamLeader", ["raise-referral", "documents", "send-referrals", "gazette"]],
      ["deliveryManager", ["raise-referral", "documents", "send-referrals", "gazette", "delete-application", "settings"]],
      ["judge", ["my-referrals"]],
      ["caseworkerJudge", ["raise-referral", "documents", "my-referrals"]],
      ["neither", []]
    ] as const)("should give the %s only the guides their audience and capabilities allow, in order", (user, expected) => {
      // Act
      const result = guidesFor(USERS[user]);

      // Assert
      expect(slugs(result)).toEqual(expected);
    });

    it("should break an order tie by slug so the list is stable", () => {
      // Arrange
      fixtures.splice(0, fixtures.length, guide("b-guide"), guide("a-guide"));

      // Act
      const result = guidesFor(USERS.caseworker);

      // Assert
      expect(slugs(result)).toEqual(["a-guide", "b-guide"]);
    });
  });

  describe("availability", () => {
    const AAT_GUIDES = [
      guide("citizen-route", { availability: "aat-only" }),
      guide("paper-route", {
        order: 2,
        blocks: [
          { kind: "paragraph", text: "Everywhere" },
          { kind: "paragraph", text: "Only in AAT", availability: "aat-only" }
        ]
      })
    ];

    it("should name exactly the environments whose flows exist", () => {
      expect([...AAT_ONLY_ENVIRONMENTS].sort()).toEqual(["aat", "development", "test"]);
    });

    it.each([...AAT_ONLY_ENVIRONMENTS])("should show aat-only guides and blocks in %s", (environmentName) => {
      // Arrange
      fixtures.splice(0, fixtures.length, ...AAT_GUIDES);
      settings.set("environmentName", environmentName);

      // Act
      const result = guidesFor(USERS.caseworker);

      // Assert
      expect(slugs(result)).toEqual(["citizen-route", "paper-route"]);
      expect(result[1]?.blocks).toHaveLength(2);
    });

    it.each(["prod", "production", "perftest", "ithc", "demo", "", "AAT"])(
      "should hide aat-only guides and blocks when the environment is %j",
      (environmentName) => {
        // Arrange
        fixtures.splice(0, fixtures.length, ...AAT_GUIDES);
        settings.set("environmentName", environmentName);

        // Act
        const result = guidesFor(USERS.caseworker);

        // Assert
        expect(slugs(result)).toEqual(["paper-route"]);
        expect(result[0]?.blocks).toEqual([{ kind: "paragraph", text: "Everywhere" }]);
      }
    );

    it("should leave the shipped guide itself unchanged when it removes a block", () => {
      // Arrange
      fixtures.splice(0, fixtures.length, ...AAT_GUIDES);
      settings.set("environmentName", "prod");

      // Act
      guidesFor(USERS.caseworker);

      // Assert
      expect(fixtures[1]?.blocks).toHaveLength(2);
    });
  });

  describe("guideFor", () => {
    it("should find a guide the user may read", () => {
      expect(guideFor(USERS.teamLeader, "gazette")?.title).toBe("Title gazette");
    });

    it("should answer undefined for an unknown slug", () => {
      expect(guideFor(USERS.deliveryManager, "no-such-guide")).toBeUndefined();
    });

    it("should answer undefined for a guide the user may not read, as for one that does not exist", () => {
      expect(guideFor(USERS.caseworker, "gazette")).toBeUndefined();
      expect(guideFor(USERS.caseworker, "my-referrals")).toBeUndefined();
      expect(guideFor(USERS.judge, "documents")).toBeUndefined();
    });
  });

  describe("guidesForContext", () => {
    it("should list a context's guides in guide order, not content order", () => {
      expect(slugs(guidesForContext(USERS.caseworker, "case-documents"))).toEqual(["raise-referral", "documents"]);
    });

    it("should leave out a context's guide the user may not read", () => {
      expect(guidesForContext(USERS.caseworker, "gazette")).toEqual([]);
      expect(slugs(guidesForContext(USERS.teamLeader, "gazette"))).toEqual(["gazette"]);
    });

    it("should answer nothing for a context no guide names", () => {
      expect(guidesForContext(USERS.deliveryManager, "case-notes")).toEqual([]);
    });
  });
});
