/**
 * Request/response doubles for page tests.
 *
 * Shared rather than inlined per file, and the reason is a change this app has already lived through.
 * Phase 5 moved identity from a request header to a session, and
 * every page test that had built its own double with a `header()` function broke at once, because the
 * doubles had no `session` for the namespace helper to write to. One place to change would have been
 * one edit.
 *
 * `pageRequest({ teamLeader: true })` is the case of a signed-in Team leader, which is what most tests actually
 * want to express; the session shape is an implementation detail they should not have to know.
 *
 * Excluded from the build in `tsconfig.json`: it imports `vitest`, so it must not reach `dist`.
 */
import {
  ACCESS_GAZETTE,
  ALLOCATE_REFERRALS,
  type CallerAccess,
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
import type { Request, Response } from "express";
import { vi } from "vitest";
import type { RefreshClaim } from "./auth/guarded-session-store.js";
import type { RefreshCoordinator, SessionReplacer } from "./auth/session.js";

const CASEWORK = [OVERRIDE_PRIVACY, DELETE_NOTE, DELETE_WITNESS, MANAGE_SHARED_QUERIES, REPAIR_CCD, ALLOCATE_REFERRALS];

/**
 * What api's `GET /me` answers for each persona, which is all a page decides from.
 *
 * Restated from api's `RoleCapabilities` rather than imported from the mock's table, because nothing outside the
 * client package may import the mock. The legacy admin is here so a page test can show it gets Team leader's grants
 * and never the Gazette.
 */
export const PERSONA_ACCESS = {
  teamLeader: { staff: true, judicial: false, capabilities: [...CASEWORK, ACCESS_GAZETTE, VIEW_MANAGEMENT_INFORMATION] },
  deliveryManager: {
    staff: true,
    judicial: false,
    capabilities: [...CASEWORK, ACCESS_GAZETTE, MANAGE_PROCESS_CONFIG, VIEW_MANAGEMENT_INFORMATION, DELETE_APPLICATION]
  },
  legacyAdmin: { staff: true, judicial: false, capabilities: CASEWORK },
  caseworker: { staff: true, judicial: false, capabilities: [] },
  judge: { staff: false, judicial: true, capabilities: [] },
  none: { staff: false, judicial: false, capabilities: [] }
} as const satisfies Record<string, CallerAccess>;

export interface PageRequestOptions {
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  /** Signed in at all. Defaults to true, since `requireAuth` means a page only runs when someone is. */
  signedIn?: boolean;
  /** Signed in holding the privileged role. */
  teamLeader?: boolean;
  deliveryManager?: boolean;
  /** Signed in as this persona, alongside any of the flags. */
  persona?: Persona;
  /** The stored `/me` answer verbatim, for tests of a malformed one. Overrides the persona options. */
  access?: unknown;
  /**
   * Signed in holding the judicial role — the persona `/judicial/**` is for.
   *
   * Independent of `teamLeader` rather than a level above it, because the two are separate personas: a
   * judicial test user who also passed as a Team leader would make "a caseworker is refused the judicial
   * area" untestable in the direction that matters.
   */
  judicial?: boolean;
  /** Display name recorded in the audit columns. */
  name?: string;
  /** An in-flight login, as `startFlow` leaves it. Only the three flow endpoints care. */
  flow?: unknown;
  /** The stored id token, which logout needs to end the IDAM session. */
  idToken?: string;
  /**
   * The stored access token, which every `deed-poll-api` call is made with.
   *
   * Defaults to undefined rather than to a value, because a page that reads it and a page that does
   * not are both ordinary — and a default would make "the token reaches api" untestable by making it
   * true whether or not the page passed one on.
   */
  accessToken?: string;
  /**
   * The IDAM subject the session was established for.
   *
   * Only the persona switcher reads it — it is how the strip marks which persona you currently are — and it
   * is deliberately not derived from `teamLeader`/`judicial`, because the two answer different questions: those
   * say what the session may do, this says who IDAM authenticated. A session whose subject matches no
   * persona is the ordinary case for a real user, not an error.
   */
  subject?: string;
  originalUrl?: string;
}

export function pageRequest({
  params,
  query,
  body,
  signedIn = true,
  teamLeader = false,
  deliveryManager = false,
  persona,
  access,
  judicial = false,
  name,
  flow,
  idToken,
  accessToken,
  subject,
  originalUrl
}: PageRequestOptions = {}): RequestDouble {
  const personas: Persona[] = [
    ...(persona ? [persona] : []),
    ...(teamLeader ? (["teamLeader"] as const) : []),
    ...(deliveryManager ? (["deliveryManager"] as const) : []),
    ...(judicial ? (["judge"] as const) : [])
  ];
  const user = signedIn ? currentUser(access ?? combinedAccess(personas), name) : undefined;

  const req = {
    params: params ?? {},
    query: query ?? {},
    body,
    originalUrl: originalUrl ?? "/",
    // A browser's own navigation or form post prefers HTML, so content negotiation answers the first type offered.
    accepts: (types: string[]) => types[0],
    sessionStore: refreshCoordinatorDouble(),
    session: sessionDouble({
      ...(user ? { user } : {}),
      ...(flow ? { flow } : {}),
      ...(idToken ? { idToken } : {}),
      ...(accessToken ? { accessToken } : {}),
      ...(subject ? { subject } : {})
    })
  } as unknown as RequestDouble;

  return req;
}

/** A caller holding several personas at once gets the union of their answers, as api's would be. */
function combinedAccess(personas: readonly Persona[]): CallerAccess {
  const answers = personas.map((each) => PERSONA_ACCESS[each]);
  return {
    staff: answers.some((answer) => answer.staff),
    judicial: answers.some((answer) => answer.judicial),
    capabilities: answers.flatMap((answer) => answer.capabilities)
  };
}

/**
 * A session with the three callback-style methods `express-session` provides.
 *
 * Modelled rather than stubbed to `undefined` because the code under test depends on what they *do*,
 * not just that they are called: `signIn` regenerates before writing the user, and a double whose
 * `regenerate` did nothing would pass whether or not that ordering held. So `regenerate` clears the
 * data, as the real one does, and writing the user first would lose it.
 *
 * Each takes an error-first callback, and each can be made to fail — the save/regenerate error paths
 * are the ones that would otherwise sign someone in without persisting it.
 */
export function sessionDouble(deedPoll: Record<string, unknown> = {}): SessionDouble {
  const session = {
    deedPoll,
    save: vi.fn((callback?: (error?: Error) => void) => callback?.()),
    reload: vi.fn((callback?: (error?: Error) => void) => callback?.()),
    regenerate: vi.fn((callback?: (error?: Error) => void) => {
      session.deedPoll = {};
      callback?.();
    }),
    destroy: vi.fn((callback?: (error?: Error) => void) => {
      session.deedPoll = {};
      callback?.();
    })
  } as unknown as SessionDouble;

  return session;
}

/**
 * The session store as the refresh sees it, always granting the lease. A real store's lease, waits and refusals are
 * tested against Redis in `src/auth/refresh-coordination.test.ts`; this lets a unit test reach the refresh at all,
 * since without a coordinating store it fails closed. It also reports every session a re-sign-in replaces as still
 * stored; the race in which one is not is driven against Redis in `src/auth/session-lifecycle.test.ts`.
 */
export function refreshCoordinatorDouble(claim?: RefreshClaim): RefreshCoordinatorDouble {
  const refreshClaim: RefreshClaim = claim ?? { outcome: "acquired", lease: "a-lease" };
  return {
    claimRefresh: vi.fn(() => Promise.resolve(refreshClaim)),
    attachRefreshLease: vi.fn(),
    releaseRefresh: vi.fn(() => Promise.resolve()),
    destroyExisting: vi.fn(() => Promise.resolve(true))
  } as unknown as RefreshCoordinatorDouble;
}

export type Persona = keyof typeof PERSONA_ACCESS;

export type RefreshCoordinatorDouble = RefreshCoordinator &
  SessionReplacer & {
    claimRefresh: ReturnType<typeof vi.fn>;
    attachRefreshLease: ReturnType<typeof vi.fn>;
    releaseRefresh: ReturnType<typeof vi.fn>;
    destroyExisting: ReturnType<typeof vi.fn>;
  };

export type SessionDouble = Request["session"] & {
  deedPoll: Record<string, unknown>;
  save: ReturnType<typeof vi.fn>;
  reload: ReturnType<typeof vi.fn>;
  regenerate: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
};

export type RequestDouble = Request & { session: SessionDouble; sessionStore: RefreshCoordinatorDouble };

export type ResponseDouble = Response & {
  render: ReturnType<typeof vi.fn>;
  redirect: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
};

export function pageResponse(): ResponseDouble {
  const res = {
    render: vi.fn(),
    redirect: vi.fn(),
    status: vi.fn(),
    setHeader: vi.fn(),
    end: vi.fn(),
    locals: {}
  } as unknown as ResponseDouble;
  res.status.mockReturnValue(res);
  return res;
}

/**
 * A rendered page without its sign-out forms (the header's, which every layout draws, and the timeout dialog's) (plan
 * `docs/plans/completed/20261106-ithc-csrf-and-headers.md`, D4). For a template test that counts a page's own forms or buttons;
 * `src/pages/layouts/app.njk.test.ts` pins the sign-out form itself.
 */
export function withoutSignOutForm(html: string): string {
  return html.replace(/<form method="post" action="\/logout"[^>]*>[\s\S]*?<\/form>/g, "");
}
