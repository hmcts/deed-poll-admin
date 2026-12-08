/**
 * Where a guide's back link returns to: the page, and on the case page the tab, whose "Help with …" link was followed
 * (Steve, 2026-12-08: "I should be able to visit the guidance and navigate back to the tab where I was working").
 *
 * The place travels in the guide's `?from=` query, so it is user input, and it becomes an `href`. Only a same-site
 * path under the two areas that link to guidance is accepted: it must start with `/deed-polls` or `/judicial`, so it
 * can never be `//host` or `https:`, and it is made of path segments and an optional tab fragment only, with no query.
 * Anything else is null, and the guide falls back to "All guidance".
 */
const RETURN_PATH = /^\/(?:deed-polls|judicial)(?:\/[A-Za-z0-9-]+)*(?:#[a-z][a-z0-9-]*)?$/;
const MAX_LENGTH = 200;

/** The value as a path the back link may use, or null when it is anything else. */
export function returnPath(value: unknown): string | null {
  return typeof value === "string" && value.length <= MAX_LENGTH && RETURN_PATH.test(value) ? value : null;
}

/** A guide's address, carrying the place to return to when there is one the guide page will accept. */
export function withReturn(href: string, from: string | null | undefined): string {
  const back = returnPath(from);
  return back === null ? href : `${href}?from=${encodeURIComponent(back)}`;
}

/** The path of the page being drawn, without its query: what a link on it offers as the place to return to. */
export function currentPath(req: { originalUrl: string }): string {
  return req.originalUrl.split("?")[0] ?? "";
}
