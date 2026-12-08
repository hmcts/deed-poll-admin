/**
 * Which guides a user may read (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 2, 10 and 12).
 *
 * Access is api's `GET /me` answer, never a role string: the guide's audience against `staffAccess`, and its one
 * `requires` capability against `can`. A guide the user may not see is simply absent, so a page can answer 404 for
 * it and not disclose that it exists.
 */
import { type CurrentUser, can, staffAccess } from "@hmcts/deed-poll";
import config from "config";
import { GUIDES } from "./content/index.js";
import type { Guide, GuideContext } from "./guide.js";

/**
 * Where an `aat-only` guide or block may be shown: the environments whose flows exist. An allowlist, for the reason
 * `libs/deed-poll/src/auth/plain-http.ts` gives, so an unset or unknown environment name hides the content. Preview
 * deploys as `aat` and writes to AAT's data, so it shows what AAT shows. **Do not turn this into a negation.**
 */
export const AAT_ONLY_ENVIRONMENTS = new Set(["development", "test", "aat"]);

/** The guides the user may read, in list order, with any block not available here removed. */
export function guidesFor(user: CurrentUser): Guide[] {
  const isAatOnlyShown = AAT_ONLY_ENVIRONMENTS.has(config.get<string>("environmentName"));
  return GUIDES.filter((guide) => mayRead(user, guide) && (guide.availability === undefined || isAatOnlyShown))
    .map((guide) => (isAatOnlyShown ? guide : { ...guide, blocks: guide.blocks.filter((block) => block.availability === undefined) }))
    .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

/** One guide, or undefined when it does not exist or this user may not read it, which look the same. */
export function guideFor(user: CurrentUser, slug: string): Guide | undefined {
  return guidesFor(user).find((guide) => guide.slug === slug);
}

/** The guides a place links to, for this user, in list order. */
export function guidesForContext(user: CurrentUser, context: GuideContext): Guide[] {
  return guidesFor(user).filter((guide) => guide.contexts.includes(context));
}

function mayRead(user: CurrentUser, guide: Guide): boolean {
  const access = staffAccess(user);
  const hasAudience = guide.audience === "staff" ? access.staff : access.judicial;
  return hasAudience && (guide.requires === undefined || can(user, guide.requires));
}
