# Plan: resend a sent Gazette batch (deed-poll-admin)

## Overview

A Gazette batch that is **Sent** can be resent: a new email with fresh download links to the same spreadsheets, to the
Gazette recipient currently saved. This is ADR-0013 (`deed-poll-documentation`, hmcts/deed-poll-documentation#16),
decided by Steve on 2026-12-03, and deed-poll-api's plan `docs/plans/20261203-gazette-resend.md` builds the operations
this screen calls. This plan adds the screen.

**Run only after the api's resend has merged**, and its `openapi.json` is the contract: Task 1 refreshes admin's copy from
it. The api's own plan is the specification for the operations, their refusal codes and the `filesAvailableUntil` and
`resendCount` fields on the batch status.

## Context

- **The request pages**: `src/pages/deed-polls/gazette/requests/[batchId].ts` and `.njk` (the status page, its `en` and `cy`
  copy, the `Preparing`, `Sending`, `Sent`, `NotSent` and `Uncertain` sentences), `requests/index.ts` and `.njk`.
- **The Gazette journey and its confirmation**: `src/gazette/journey.ts` (a signed, session-bound journey with a confirmation
  carrying the `Idempotency-Key` minted when the page renders), `src/gazette/send-deadline.ts`, and
  `src/pages/deed-polls/gazette/batch.ts` and `.njk` (the review, confirmation and recovery states). A resend copies this
  shape; do not generalise it.
- **The unknown-outcome pattern**: `libs/deed-poll/src/gazette/errors.ts` (`GazetteOutcomeUnknownError`),
  `libs/deed-poll/src/gazette/service.ts` (`submitGazetteNotice` through `callGazetteApi`, which accepts only typed Gazette
  refusals as evidence of non-admission), and `libs/deed-poll-api-client/src/api/client.ts` around its Gazette refusal
  handling (a 409 or 503 with a published code). `docs/plans/completed/` has the Gazette plans.
- **Application deletion's confirmation** (`src/application-deletion/journey.ts`, `progress.ts`, `status-page.ts`) is the
  second precedent for a sealed request that is replayed, never re-keyed.
- **The api client**: `libs/deed-poll-api-client/src/api/wire.ts` (the Gazette refusal code list, the response schemas),
  `client.ts`, `openapi.json`, `SPEC-PROVENANCE.md` (how a refresh is taken and recorded), `contract.test.ts`, and the mock
  `libs/deed-poll-api-client/src/mock/gazette-requests.ts`.
- **Gating**: `src/app.ts` mounts `requireCapability(ACCESS_GAZETTE)` once on `/deed-polls/gazette`, and `src/app.test.ts`
  reads the pages directory off the filesystem, so a new page under it is gated by where it lives. Team leaders and Delivery
  Managers hold it. Nothing new is needed.
- **Tests and journeys**: `e2e-tests/tests/gazette.spec.ts` and `e2e-tests/playwright.gazette.config.ts` (`yarn test:gazette`,
  mock 3216, app 3316, Redis database 1, local IDAM 5556).
- Read `CLAUDE.md` before starting, in particular "Deployment and sessions", "Security events", "Abuse limits" and the Gazette
  paragraph near its top.

## Decisions (implement these, do not revisit)

1. **The Gazette request page offers the resend** only for a batch that is `Sent` and whose `filesAvailableUntil` is in the
   future, with a "Resend this email" link and the sentence "The spreadsheets are kept until {date}." For a Sent batch whose
   files are gone it says so: "The spreadsheets are no longer kept, so this email cannot be resent here." No link on
   `Preparing`, `Sending`, `NotSent` or `Uncertain`, whose existing sentences are unchanged.
2. **A resend history** on that page: each resend's date, who sent it, the recipient and its status, newest first, from
   `GET …/resends`. A failed read says so and never reads as "none".
3. **The confirmation page** `src/pages/deed-polls/gazette/requests/[batchId]/resend.ts` (GET and POST): it shows the batch
   (date first sent, number of applications, adult and minor counts), the **recipient currently saved** with a sentence that
   it is the saved recipient, and a confirmation checkbox. The POST body carries the **recipient revision** the person saw. A
   signed, session-bound control, built like `src/gazette/journey.ts`, carries the `Idempotency-Key` minted **when the page
   renders** (never at the POST), the batch id and that revision, with an 8-hour TTL. Only the literal confirm action writes;
   Cancel is a link. A double submit, a back-navigated resubmit and a retry all carry the same key.
4. **Outcomes**, each in this app's own words (never the api's prose), `en` and `cy` with `cy` mirroring `en` pending
   translation:
   - 202 or 200 is a 303 to the request page with a banner "The email has been sent again." only for `Sent`; the resend's own
     status otherwise. Never claim delivery or publication.
   - 409 `RECIPIENT_CHANGED`: redraw the confirmation from a fresh read, with the new recipient shown, and nothing sent.
   - 409 `FILES_UNAVAILABLE`, `BATCH_NOT_SENT` and `RESEND_IN_PROGRESS`, 503 `GAZETTE_UNAVAILABLE`, 403 and 429: each its own
     sentence, with a way back to the request page.
   - An answer that never came (a timeout, a transport failure, a 5xx, an unreadable 202) is an **unknown outcome**: keep the
     sealed key and body and offer only "Check this resend", which replays the same POST. Never read to guess, never mint a
     new key, never offer "send again". It follows ADR-0007.
5. **`Uncertain` and `NotSent` batches are never resent from here**, and their pages say what they say today.
6. **No new capability, role or route gate**: the screen sits under `/deed-polls/gazette`. Nothing from AM.
7. **Never log the recipient, a key or an api message**; an api message reaches a log only through `forLog`.

## Development Approach

- One task at a time, in order. Commit after each.
- The mock implements the new operations first, so every task's tests run against it.
- Welsh is pending as elsewhere: `cy` mirrors `en`, and `src/pages/deed-polls` is already on the Welsh extractor's `INCLUDE`.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. Redis must be running (`docker start deed-poll-redis`)
for the session suites. They must be green after every task.

```bash
yarn lint
yarn build
REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force
git diff --check
```

Never a bare `yarn test`. Run `yarn test:gazette` by hand at Task 4; it is not a validation command.

## Implementation Steps

### Task 0: Baselines
- [x] Record the results of the validation commands on this branch's base in this file.

  Baseline on `98ea546` (2026-12-04), all green:
  - `yarn lint`: no errors; one info only (Biome config schema 2.6.4, CLI expects 2.6.9), 737 files checked.
  - `yarn build`: 8 of 8 tasks successful.
  - `REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force`: 8 of 8 tasks successful.
    Root app 198 files / 3899 tests; deed-poll 83 / 1993; deed-poll-api-client 26 / 1692; cloud-native-platform 13 / 156;
    express-govuk-starter 13 / 136; express-session-postgres 2 / 85; simple-router 4 / 45; express-session-redis 1 / 7.
  - `git diff --check`: clean.

### Task 1: The contract, client, mock and service
- [x] Refresh `libs/deed-poll-api-client/openapi.json` from the api's merged master, as `SPEC-PROVENANCE.md` describes, and
  record the source commit there. The api's merged master is `082629e3` (API PR #292, which merged the resend), and its
  document is **already generated** at `/tmp/gazette-resend-spec/openapi-082629e3.json` (raw SHA-256
  `44e103f0a7ba9c577a27fa13ae2c64b962aff0f38e40ffd7874169f30bbbc6b7`, taken 2026-12-04 with `OPENAPI_OUTPUT_PATH=… ./gradlew
  integration --tests '*OpenAPIPublisherTest' --rerun` in a throwaway detached api worktree at that commit). Do not run the
  api's build: copy that file, format it 2-space then with Biome, check it parses equal to the raw one, and record the delta
  against the previous copy in `SPEC-PROVENANCE.md` in the table's own style.
- [x] `wire.ts` (the three operations, `filesAvailableUntil`, `resendCount`, the new refusal codes), `client.ts`, and the
  Gazette seam so a published resend refusal is evidence of non-admission and anything else is an unknown outcome.
- [x] The mock implements the operations with scenarios for each outcome in decision 4 and for files being unavailable.
- [x] Domain functions in `libs/deed-poll/src/gazette/service.ts` (`findGazetteResends`, `submitGazetteResend`) and
  `contract.test.ts` updated. Tests beside each.

### Task 2: The request page
- [x] Decisions 1 and 2 in `requests/[batchId].ts` and `.njk`, with a template test for every state and for the failed read.

### Task 2b: The recipient read (api#295)
A Team leader cannot call `GET /caseworker/gazette-settings` (Delivery Manager only), so the confirmation page's recipient and revision come from a
new api read, `GET /caseworker/gazette-notices/{batchId}/resend-recipient` (`ACCESS_GAZETTE`, API PR #295, merged as `951b027b`): 200
`GazetteResendRecipientResponse` with `recipientEmail` (nullable) and `recipientRevision`; 404 for an unknown batch; 403 without `ACCESS_GAZETTE`.
Decision 3 and 4's "the recipient currently saved" and "redraw from a fresh read" use **this** read, never the settings read.
- [x] Refresh `libs/deed-poll-api-client/openapi.json` again from `/tmp/gazette-resend-spec2/openapi-082629e3-plus-295.json` (raw SHA-256
  `d260834880ee5ef733f726847a115dd7b622424ab6c328efc280f7931d9cd031`): api's resend commit `082629e3` with only #295's commit
  `1b2463b0` cherry-picked on it, **deliberately not master `951b027b`**, whose spec also carries #293's citizen routes and #294's Gazette
  publication choice, which other admin work owns. Delta against the copy from Task 1: **one path and one schema added, nothing changed or removed.**
  Format 2-space then Biome, check it parses equal, and record it in `SPEC-PROVENANCE.md` in the table's own style, saying why the source is not master.
- [x] `wire.ts`, `client.ts` and the mock for the read (the mock enforces `ACCESS_GAZETTE` only, has scenarios for a saved recipient, none saved and a
  recipient changing between two reads), a domain function in `libs/deed-poll/src/gazette/service.ts` (`findGazetteResendRecipient`), `contract.test.ts`,
  and tests beside each, including that a Team leader gets it and a caseworker is refused.

### Task 3: The confirmation and the outcomes
- [x] Decisions 3 to 5: `requests/[batchId]/resend.ts` and its template, the sealed journey, every outcome in decision 4,
  and the unknown-outcome page. `src/app.test.ts` proves the new page sits under the Gazette gate.
- [x] Tests: the key is minted at render and reused on a resubmit; each refusal; the unknown outcome never re-keys; a caseworker
  (without `ACCESS_GAZETTE`) is refused before anything is read.

### Task 4: Journeys and documentation
- [x] Extend `e2e-tests/tests/gazette.spec.ts`: send a batch, resend it, see it in the history; files unavailable; the
  recipient changing between viewing and confirming. Run `yarn test:gazette` by hand.
- [x] `CLAUDE.md`'s Gazette paragraph and `docs/DEPLOYMENT.md` (deploy order: the api's resend on every replica first). The
  paragraph says request status pages "offer refresh and never a resend control" and that "unknown outcomes never offer a
  new key": reword the first so it stays true only of Preparing, Sending, NotSent and Uncertain, and say a Sent batch can be
  resent from its own confirmation page, with its own key and the same unknown-outcome rule.
- [x] Record the final validation results against Task 0 in this file.

## Success criteria

- A Team leader or Delivery Manager can resend a Sent batch while its files are kept, sees the history, and is never offered a
  resend for an Uncertain or NotSent batch; an unknown outcome is checked, never repeated; every validation command is green.

## Not in this plan

- The api (its own plan), and any limit on how many times a batch is resent (none, by decision).

### Final validation (2026-12-04, against Task 0)

- `yarn lint`: no errors (one info, Biome config schema version).
- `yarn build`: 8 of 8 tasks successful.
- `REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force`: 8 of 8 successful. Root app 200 files / 3931 tests; deed-poll 84 / 2006; deed-poll-api-client 26 / 1726; others unchanged from the baseline.
- `git diff --check`: clean.
- `yarn test:gazette` by hand (Redis on 6316): the new resend journey passes. Three older journeys (the first worklist test, and the legacy admin and ordinary caseworker refusals) failed at IDAM sign-in in this environment (timeout waiting for the redirect after login), unrelated to the resend; the other nine passed.
- Rerun by Yarrow on the final head, 2026-12-04 (`yarn test:gazette --workers=1`, Redis on 6316, local IDAM on 5556): **12 of 12 passed**, the three journeys above included. Their earlier failures were IDAM sign-in timeouts, not the resend.
