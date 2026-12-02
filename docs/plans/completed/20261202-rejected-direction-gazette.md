# Plan: a Rejected direction asks no Gazette question — Admin

## Overview

Status: implemented, in review.

This is the admin half of deed-poll-api#290. Steve found the bug on 2026-12-01 and decided the fix on 2026-12-02.
When a Master rejects an application, the direction form still demands the answer to "Are there any changes to the
standard publications in the Gazette?". A rejected application is not published: the applicant is first contacted with
the decision and asked whether they wish to proceed.

Steve's decisions (2026-12-02):

1. The decisions stay `Approved` / `Rejected`.
2. On `Rejected`, the Gazette question is not asked and its answer is not validated. api stores null and discards any
   answer sent.
3. The directions or reasons stay **optional** on a rejection.

api#290 makes the same change in api's parser and contract. **Deploy order: api#290 first.** Against an older api, a
Rejected direction with no answer is refused with a 400 naming `changesToStandardPublication`. The form would then show
that error against a question it does not display, so this PR must not merge before #290.

## Context

Planning baseline: admin `d92c732` (master including #434 and #435). Fetch and record the execution SHA. Read
`CLAUDE.md` in full, especially the "Personas and role gating" bullets on the Master's Gazette answer and on changing
or withdrawing a direction, and `.claude/rules/*.md`.

Read first:

- `libs/deed-poll/src/judicial/schemas.ts`: `directionSchema`, where `changesToStandardPublication` is a required
  `z.boolean`, plus the `superRefine` that requires directions when it is true.
- `src/pages/judicial/referrals/[referralId]/direction.ts`: the GET form, the check step, the POST (`decide`) and the
  PUT (`reviseDirection`, `?change=1`), and how each reads the body.
- `src/pages/judicial/referrals/direction-form.njk` and `direction-check.njk`: the radios, the Gazette radios, the
  directions textarea and the check page's rows.
- `libs/deed-poll/src/judicial/view.ts` and `src/pages/judicial/referrals/referral.njk`: how a recorded direction is
  read back to the Master. A null answer must read "Not recorded" or be absent, never "No".
- `libs/deed-poll-api-client/src/mock/server.ts`: the direction handlers (around lines 1690–1750),
  `directionsMissing` (around line 3487) and the note text (around lines 3288–3311). The mock must restate api#290's
  rule exactly: on Rejected the answer is not required, any answer is discarded and null stored, and the note has no
  Gazette sentence.
- `libs/deed-poll-api-client/openapi.json`, `SPEC-PROVENANCE.md` and `src/api/contract.test.ts`.
- `libs/deed-poll/src/referrals/referrals-view.ts`, `src/pages/deed-polls/referral-detail.njk` and
  `src/direction-notice/*` (#434): the caseworker's reading of a null answer. These are expected to need no change,
  but confirm it with a test for a Rejected direction.

**The spec to copy in:** `/tmp/aspen-spec/openapi-16860f2.json`, generated from api#290's head
`16860f225c8e980b4b0c646811622e63c0113db9` with
`OPENAPI_OUTPUT_PATH=… ./gradlew integration --tests '*OpenAPIPublisherTest' -I <workspace>/.context/scripts/no-checkstyle.gradle --rerun`.
A parsed comparison against the current copy changes exactly one path, `/judicial/referrals/{referralId}/direction`, and
three schemas, `JudicialDirectionRequest`, `JudicialReferralDetail` and `ReferralResponse`. Nothing is added or
removed. Write it formatted as the current file is formatted. If the file is missing, regenerate it from that commit in
a throwaway detached api worktree, never one ralphex is using.

## Development Approach

- **Spec and wire types:** replace `openapi.json` with the copy above, keeping its formatting. Add a
  `SPEC-PROVENANCE.md` entry in the file's own style, with source, date, how and delta, noting it is **unmerged** api#290.
  Update the wire types so the request's `changesToStandardPublication` is `boolean | null` and optional. Keep
  `contract.test.ts` green.
- **`directionSchema`:** the Gazette answer is required only when `decision` is `Approved`. On `Rejected`, ignore any
  posted answer and produce `changesToStandardPublication: null`, sent as null or omitted, whichever the client's wire
  type expresses honestly. Do not apply the directions rule. Directions keep their length bound. A missing decision
  still reports a missing Gazette answer as today, mirroring api.
- **Form:** the Gazette radios become a GOV.UK **conditional reveal** under the **Approved** decision radio
  (`conditional: { html: … }` on that item), so they show only when Approved is chosen. With JavaScript off, GOV.UK
  shows the revealed content anyway, and the server ignores it on Rejected. Prefill and the refused-save redraw keep
  working, including an error on the revealed radios with the summary link reaching them. The directions textarea stays
  where it is, outside the reveal, because its label says "Directions/Reasons" and it serves both decisions. Its hint
  should not say it is required for a rejection.
- **Check page:** leave the Gazette row out for a rejection, rather than showing an empty answer.
- **Change a direction** (`?change=1`): prefill a Rejected direction with nothing selected in the hidden Gazette
  radios. Approved to Rejected and Rejected to Approved both work, the second requiring the answer again.
- **Mock:** restate api#290's rule as above, and pin it in the mock's tests.
- **Reading back:** the Master's referral page and the caseworker's referral pages show no Gazette answer for a
  rejection, or "Not recorded", never "No". #434's direction notice shows no warning.
- **Content** in en with cy mirroring it, and `yarn welsh:extract`.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time, and never bare `yarn test`. They must be green
after every task. Start a private Redis first, and stop it at the end:
`docker run -d --rm --name ralphex-redis-rejected -p 127.0.0.1:6392:6379 redis:7-alpine`. Baseline: master `d92c732`.

```bash
REDIS_URL=redis://127.0.0.1:6392 yarn turbo test test:app --concurrency=1 --force
REDIS_URL=redis://127.0.0.1:6392 yarn test:coverage
yarn lint
yarn build
yarn welsh:check
git diff --check
```

The audit is clean on master since #435. Run `yarn npm audit --recursive --environment production` once at the end and
report what it says.

E2E: extend the judicial direction journey, or add one, for a Rejected direction: no Gazette question shown, a
successful save, and the check page without the row. Use a private-port config (mock 3224, app 3324, Redis database 10).
3221 to 3223 belong to other suites, and 3000/3200 may be another session's. Run only the changed specs, and stop any
containers started.

## Implementation Steps

### Task 1: Contract, wire types and mock

- [x] Copy in the spec, add the provenance entry, update the wire types and keep `contract.test.ts` green.
- [x] Make the mock follow api#290's rule for POST and PUT, with no Gazette sentence in a rejection's note, and test
  it.

### Task 2: Schema, form and check page

- [x] `directionSchema`, as above, with tests:
  - Rejected with no answer;
  - Rejected with an answer, which is ignored;
  - Rejected with no directions;
  - Approved with no answer, which is refused;
  - Approved with Yes and no directions, which is refused;
  - a missing decision.
- [x] The conditional reveal under Approved, the check page without the row on Rejected, change-a-direction prefill,
  and a refused-save redraw.
- [x] Template tests: the radios sit inside Approved's conditional, axe passes, and the error summary reaches a
  revealed field.

### Task 3: Reading back, E2E and documentation

- [x] Tests that a Rejected direction shows no "No" on the Master's referral page, the caseworker's referral page or
  #434's notice.
- [x] The e2e journey for a Rejected direction, as above.
- [x] Update the `CLAUDE.md` bullet on the Master's Gazette answer. Write a PR body that states the deploy order (api#290
  first).

## Success criteria

- A Master can reject without answering the Gazette question. The question appears only under Approved, and the check
  page leaves it out for a rejection.
- Approved behaves exactly as before.
- Nothing reads a rejection's null answer as "No".
- All the validation commands are green.
