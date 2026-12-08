/**
 * The account navigation's "Guidance" link, put on `res.locals` for `src/pages/layouts/account-navigation.njk`, and
 * each place's contextual "Help with …" link (`guidanceHelp`), for `src/pages/layouts/guidance-link.njk`.
 *
 * Drawn only when the registry gives this user at least one guide, so a user with nothing to read is never sent to
 * an empty list, and an anonymous visitor (the public pages) is given no link at all. Mounted after
 * `requireAnyAccess()` in `src/app.ts`, so it reads the settled `/me` answer.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { sessionUser } from "../auth/session.js";
import { guidesFor } from "./registry.js";
import { COPY, GUIDANCE_PATH, guidanceHelpView } from "./render.js";
import { currentPath } from "./return-path.js";

export function guidanceNavigationLocals(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = sessionUser(req);
    const guides = user ? guidesFor(user) : [];
    if (guides.length > 0) {
      res.locals.guidanceHelp = guidanceHelpView(guides, currentPath(req));
      const isCurrent = req.path === GUIDANCE_PATH || req.path.startsWith(`${GUIDANCE_PATH}/`);
      res.locals.guidanceNav = { href: GUIDANCE_PATH, text: COPY.navigation, isCurrent };
    }
    next();
  };
}
