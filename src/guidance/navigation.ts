/**
 * The account navigation's "Guidance" link, put on `res.locals` for `src/pages/layouts/account-navigation.njk`.
 *
 * Drawn only when the registry gives this user at least one guide, so a user with nothing to read is never sent to
 * an empty list, and an anonymous visitor (the public pages) is given no link at all. Mounted after
 * `requireAnyAccess()` in `src/app.ts`, so it reads the settled `/me` answer.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { sessionUser } from "../auth/session.js";
import { guidesFor } from "./registry.js";
import { COPY, GUIDANCE_PATH } from "./render.js";

export function guidanceNavigationLocals(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = sessionUser(req);
    if (user && guidesFor(user).length > 0) {
      const isCurrent = req.path === GUIDANCE_PATH || req.path.startsWith(`${GUIDANCE_PATH}/`);
      res.locals.guidanceLink = { href: GUIDANCE_PATH, text: COPY.navigation, isCurrent };
    }
    next();
  };
}
