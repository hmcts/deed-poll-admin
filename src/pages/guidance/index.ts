/**
 * The Guidance list: every guide this user may read, grouped by task (plan `docs/plans/20261207-staff-guidance.md`).
 *
 * Behind the global `requireAnyAccess()` and no area gate, because staff and Masters both read guidance; the registry
 * filters each guide by its own access rule. It reads nothing from api and shows no case data. English only.
 */
import type { Request, Response } from "express";
import { userFromRequest } from "../../auth/current-user.js";
import { guidesFor } from "../../guidance/registry.js";
import { COPY, guidanceListView } from "../../guidance/render.js";

export const GET = (req: Request, res: Response) => {
  res.render("guidance/index", { ...COPY, title: COPY.listTitle, groups: guidanceListView(guidesFor(userFromRequest(req))) });
};
