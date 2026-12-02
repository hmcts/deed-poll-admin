# Plan: tag Gazette rows whose Master directed changes to the publication — Admin

## Overview

Status: complete.

This is the admin half of deed-poll-api#291. #434 shows a Master's direction, with a GOV.UK warning text, on the Gazette
batch **review** for one case. The batch **selection list** and the Gazette **ready list** show nothing, because a
case summary carried nothing about referrals and a read per row is not allowed (CLAUDE.md "Direction notice").

api#291 adds `publicationChangesDirected` to `CaseSummaryResponse`, `CaseDetailResponse` and `SavedCaseResponse`. It
is true exactly when the case's latest directed live referral asked for changes to the standard Gazette publication:
the same rule as `buildDirectionNotice`. It informs and gates nothing.

Steve agreed this on 2026-12-02. This plan shows it as a **GOV.UK tag** on those two lists. **Deploy order: api#291
first.**

## Context

Planning baseline: admin `ab4c651` (master including #440). Fetch and record the execution SHA. Read `CLAUDE.md` in full
(especially "Direction notice", the Gazette area paragraphs and "No data access layer") and `.claude/rules/*.md`.

Read first:

- `src/pages/deed-polls/gazette/index.njk` (the ready list, rows around line 25) and `index.ts`.
- `src/pages/deed-polls/gazette/batch.njk` (the selection list, rows around line 23) and `batch.ts` (`buildCaseList`
  rows plus `isReviewed`/`isSelected`).
- `libs/deed-poll/src/deed-poll/list-view.ts`, `buildCaseList` and `CaseListRow`: how a summary becomes a row.
- `libs/deed-poll-api-client`: `openapi.json`, `SPEC-PROVENANCE.md`, the wire types and `contract.test.ts`.
- `src/mock/server.ts`: case summaries, the `readyForPublication` filter (around line 859), referrals and
  `toWireSummary`/`toWireDetail`, or whatever builds the case payloads. **The mock must compute the field from its own
  referrals by api's rule**, not store it, so a seeded or journey-made direction shows. Restate the rule once in the
  mock and pin it.
- `libs/deed-poll/src/referrals/direction-notice.ts` (`buildDirectionNotice`), for the shared rule and wording.
- `src/direction-notice/content.ts`, for the words the notice already uses.

**The spec to copy in:** `/tmp/aspen-spec/openapi-1972631.json`, generated from api#291's head
`19726310cb677401ceb14bb5854157b3567c1e69` with
`OPENAPI_OUTPUT_PATH=… ./gradlew integration --tests '*OpenAPIPublisherTest' -I <workspace>/.context/scripts/no-checkstyle.gradle --rerun`.
A parsed comparison against the current copy changes exactly three schemas (`CaseDetailResponse`,
`CaseSummaryResponse`, `SavedCaseResponse`), and adds or removes no path or schema. Write it formatted as the current
file is formatted. If the file is missing, regenerate it from that commit in a throwaway detached api worktree, never
one ralphex is using.

## Development Approach

- **Spec and wire types:** copy in the spec, add a `SPEC-PROVENANCE.md` entry in the file's style (note it is
  **unmerged** api#291), add `publicationChangesDirected: boolean` to the three wire types, and keep `contract.test.ts`
  green.
- **Mock:** compute `publicationChangesDirected` for every case response from the case's referrals by api's rule:
  - latest `Decided` or `Closed` by `decisionDate`, with null oldest and ties broken by the greater id;
  - true only when its `changesToStandardPublication === true`.

  Test it, including a rejection (null answer), a withdrawn direction, a later No, and Closed.
- **`CaseListRow`** gains a boolean, for example `publicationChangesDirected`, taken from the summary as it is. Do not
  recompute it here.
- **Both lists:** when it is true, show a GOV.UK **tag** on the row. Use a warning-style class such as
  `govuk-tag--orange` or `--yellow`, following the design system's guidance on colour and on not relying on colour
  alone. Use wording from `src/direction-notice/content.ts` or a new key beside it, for example "Master directed
  changes" (en, with cy mirroring en).
  - **Ready list:** add it in the reference cell or a new column. Choose whichever keeps the table accessible, and pin it
    with a template test.
  - **Batch selection list:** add it next to the reference, so the person selecting sees it before reviewing. The
    per-case review keeps #434's full warning text.
- **No new reads anywhere.** Both pages already read the summaries. Pin, with the existing call-count tests, that
  neither page adds a referrals read.
- **Nothing gates on it:** no change to selection, review checks, confirmation or send.
- **Content:** en, with cy mirroring it, then `yarn welsh:extract`.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time, and never bare `yarn test`. They must be green
after every task. Start a private Redis first, and leave it running until every task is done:
`docker run -d --rm --name ralphex-redis-gflag -p 127.0.0.1:6394:6379 redis:7-alpine`. If Docker cannot start it,
**stop and report** rather than skipping the Redis suites. Baseline: master `ab4c651`.

```bash
REDIS_URL=redis://127.0.0.1:6394 yarn turbo test test:app --concurrency=1 --force
REDIS_URL=redis://127.0.0.1:6394 yarn test:coverage
yarn lint
yarn build
yarn welsh:check
git diff --check
```

Run `yarn npm audit --recursive --environment production` once at the end and report what it says.

E2E: extend the existing Gazette journeys (`yarn test:gazette`, mock 3216, app 3316, Redis database 1, local IDAM
5556) with one case whose referral directs changes, checking that the tag shows on the ready list and the selection
list. Run `yarn test:gazette` itself before marking the task done. It needs `docker start deed-poll-idam` and
`yarn idam:users`. If it cannot run, say so plainly and do not mark the task done.

**Never write the literal failure-signal word in prose**, even to say a task did not fail. ralphex reads the bare word
as the signal and stops the run.

## Implementation Steps

### Task 1: Contract, wire types and mock

- [x] Copy in the spec, add the provenance entry and the wire types, and keep `contract.test.ts` green.
- [x] Have the mock compute the field by api's rule, with tests.

### Task 2: Both lists

- [x] Carry the flag on `CaseListRow`, and show the tag on the ready list and the batch selection list.
- [x] Template tests:
  - the tag shows only when the flag is true;
  - it is not colour alone;
  - axe passes;
  - no extra api calls are made.
- [x] Add content, then `yarn welsh:extract`.

### Task 3: E2E and documentation

- [x] Extend the Gazette journey as above, and run `yarn test:gazette`. (Also repaired two stale cases in the same spec: Team leader now holds Gazette access, and a judge's case list is refused.)
- [x] Update `CLAUDE.md` "Direction notice": the lists now show the flag from api's read model, and there is still no
  per-row read.
- [x] Write a PR body stating the deploy order (api#291 first): api#291 must be serving on every replica before this app; the tag reads api's `publicationChangesDirected`, nothing gates on it, no new reads.

## Success criteria

- A Gazette-ready case whose Master directed changes to the standard publication carries a visible, accessible tag on
  the ready list and the batch selection list. Nothing else changes about the journey.
- No new api reads.
- All the validation commands are green, with the Redis suites run, and `yarn test:gazette` has passed.
