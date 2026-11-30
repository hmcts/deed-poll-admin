/**
 * Marks every response this app sends, so the upload form's script can tell admin's own answer from one made by a hop
 * in front of it (plan 20261119-upload-precheck-and-gateway-fallback; Aspen's review, 2026-11-26).
 *
 * Front Door, its WAF and the Application Gateways answer some requests themselves (a block page, a 413, a 502) and
 * those pages never carry this header, while everything admin sends does, its error pages included, because this is
 * mounted second in `createApp`, before anything can answer. `src/assets/js/upload-precheck.ts` shows an unmarked answer
 * as the gateway fallback and handles admin's own 429, 403, 404 and 5xx in this service's words.
 *
 * It says nothing an attacker can use: the host already tells anyone which service this is.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";

export const ADMIN_RESPONSE_HEADER = "X-Deed-Poll-Admin";

export function markAdminResponses(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(ADMIN_RESPONSE_HEADER, "1");
    next();
  };
}
