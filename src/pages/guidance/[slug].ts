/**
 * One guide (plan `docs/plans/20261207-staff-guidance.md`, Development Approach 3).
 *
 * A slug that does not exist and one this user may not read are the same 404, with a message naming neither, so the
 * existence of a restricted guide is not disclosed. It reads nothing from api and shows no case data. English only.
 *
 * The back link returns to the page (and tab) the guide was opened from, when its `?from=` is one `returnPath`
 * accepts, and to the Guidance list otherwise.
 */
import { NotFoundError } from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { userFromRequest } from "../../auth/current-user.js";
import { guideFor } from "../../guidance/registry.js";
import { COPY, GUIDANCE_PATH, guideView } from "../../guidance/render.js";
import { returnPath } from "../../guidance/return-path.js";

export const GET = (req: Request, res: Response) => {
  const guide = guideFor(userFromRequest(req), req.params.slug ?? "");
  if (!guide) throw new NotFoundError("Guide not found");

  const view = guideView(guide);
  const from = returnPath(req.query.from);
  res.render("guidance/[slug]", {
    ...COPY,
    title: view.title,
    guide: view,
    backLink: from ?? GUIDANCE_PATH,
    back: from === null ? COPY.allGuidance : COPY.back
  });
};
