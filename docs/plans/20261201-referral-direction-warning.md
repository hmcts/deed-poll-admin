# Plan: show a Master's direction on the Enrolment tab and in the Gazette batch review

## Overview

Status: implemented, awaiting PR (execution baseline 2e642e4; tasks in bd1d69b, f819424, 1cab1b5, 2e0b998).

A Master's direction appears today only on the case's referral pages (`referral-detail.njk`, `referral-close.njk`).
It is made up of:
- the decision;
- `directionsText`;
- the answer to "Are there any changes to the standard publications in the Gazette?" (`changesToStandardPublication`).

Nothing carries it forward. api records it and deliberately changes nothing else: "No email and no Gazette change".
The Gazette ready list reads only the case's own `publishToLondonGazette`.

So a caseworker can enrol a case, and a Team leader can send it in a Gazette batch, without seeing a direction such
as "publish the last name only" or "do not publish".

Steve's decisions (2026-12-01):

1. Show any referral direction on the **Enrolment** edit tab.
2. Show it on the **Gazette batch review** too.
3. Use the GOV.UK Design System **warning text** component
   (https://design-system.service.gov.uk/components/warning-text/, `govukWarningText`) for the publication warning.

This is an admin-only change. api already publishes the referrals and their directions
(`GET /caseworker/cases/{id}/referrals`), and the case carries the previous system's referral fields. There is no
api change, no contract change and no new capability.

## Context

Planning baseline: admin `51726c3` (master including #433). Fetch and record the execution SHA before starting.
Read `CLAUDE.md` in full, and `.claude/rules/testing.md` and `.claude/rules/e2e-testing.md`.

Read first:

- `src/pages/deed-polls/[id]/edit/[tab].ts` and `src/pages/deed-polls/edit.njk`. These are the edit tabs. Use
  `witnessWarning` (`enrolmentWitnessWarning`, `libs/deed-poll/src/witnesses/enrolment-requirement.ts`) as the
  pattern for a banner driven by the case's state on one tab. It also shows how it follows a refused save onto the
  submitted tab.
- `src/pages/deed-polls/[id].ts`, the case page. Referrals cost a call of their own there, because
  `GET /caseworker/cases/{id}` carries none. That read is **not fatal**: a failed referrals read degrades the panel
  (`unavailableReferralsView`), never the page.
- `libs/deed-poll/src/referrals/{service,referrals-view,legacy-referral-view}.ts`. These hold the states, the
  decision and direction wording, the rule that `directionsText` absent is not the same as no direction, and the
  rule that `changesToStandardPublication` stays a boolean where null means unanswered and is never "No".
- `libs/deed-poll/src/deed-poll/form-fields.ts` `LEGACY_REFERRAL_TAB`: the retired fields. A **migrated** case may
  hold its Master's decision and directions only there, and `legacy-referral-view.ts` explains why
  `publishToLondonGazette` alone is not evidence of a referral.
- `src/pages/deed-polls/gazette/batch.ts` and `batch.njk`, the `review` phase. Reviewing one case loads it with
  `findDeedPoll`, then the checklist, then `gazetteReviewVersion`. Also `libs/deed-poll/src/gazette/review.ts`.
- `src/pages/deed-polls/referral-detail.njk`, for how a direction is worded today. The new copy must agree with it.
- `libs/deed-poll-api-client` mock: referral fixtures with a decided direction, and how e2e specs seed them.

## Development Approach

### What counts as a direction to show

- **Live referrals:** a referral in the `Decided` state, or later. The direction stands until the office closes the
  referral, so a closed referral's direction still applies to the case. The latest of those by `decisionDate` is
  the one shown. If more than one has a direction, show the latest and say how many others there are, with a link
  to the case's Referrals tab.
- **Not shown:**
  - a referral withdrawn before a direction (`Withdrawn` = the applicant does not want to proceed);
  - an `Open` or `Claimed` referral with no direction yet.
- **Withdrawn by the Master:** a direction the Master withdrew is gone. The referral is back to `Claimed` with the
  direction columns cleared, so it is naturally excluded.
- **Previous system:** if the case has no live direction but `buildLegacyReferralView` finds a previous-system
  record, show that record's decision and directions fields, labelled as from the previous system.
  `publishToLondonGazette` alone brings in nothing.
- **The rule is pure.** Write it as `libs/deed-poll/src/referrals/direction-notice.ts` (or similar), with no
  database or HTTP, unit-tested over every state, both sources, null versus false, and an empty `directionsText`.

### What it says

- **Always**, when there is a direction to show: an inset or summary near the top of the tab, before the form,
  with:
  - the decision, in the referral page's own words;
  - the direction text;
  - who decided and when;
  - a link to the referral.

  The direction text is escaped (Nunjucks autoescape; never `| safe`) and keeps line breaks the way the referral
  page renders them.
- **`changesToStandardPublication === true`**: a `govukWarningText` (icon "!", `iconFallbackText` "Warning") saying
  the Master directed changes to the standard Gazette publication, with the direction text. If the case is still
  `publishToLondonGazette: true`, the warning also says so, for example: "This application is still set to be
  published in full in the London Gazette. Check the Master's direction before enrolling or sending it." Wording
  goes in `content.ts` (en) with cy mirroring en, and through `yarn welsh:extract`.
- **`changesToStandardPublication === null`** (unanswered, as on an older direction): no warning, and never
  "No changes".
- **A failed referrals read** is never fatal. The tab renders without the notice plus one line saying referral
  directions could not be loaded, with a link to the Referrals tab. Never hide the failure silently: the point is
  that nobody misses a direction.

### Where

- **Enrolment edit tab** (`tab.slug === "enrolment"`), on GET and on a refused POST, as the witness warning does.
  It reads referrals only for that tab, so other tabs cost no extra call. Keep it next to the witness warning
  without merging the two.
- **Gazette batch review**, the `review` phase for one case: the same notice and warning above the checklist. It
  reads referrals for the reviewed case only. **Do not add a read per row of the selection list.** An indicator in
  the list itself needs an api read-model and is out of scope. Note it in the PR as a possible follow-up.
- Add a `GazetteCaseReview` check, or a line in the checklist, only if Steve asks. This plan adds information, not a
  new gate.

### Not changed

- api, the OpenAPI contract and the mock's behaviour. Fixtures may be added.
- `publishToLondonGazette`: nothing sets or clears it automatically. The caseworker still decides.
- The witness warning, the Referrals tab, and the judicial pages.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. Never bare `yarn test`. They must be green
after every task. Use a private Redis on port 6391, started before the first run and stopped at the end:
`docker run -d --rm --name ralphex-redis-direction -p 127.0.0.1:6391:6379 redis:7-alpine`. Baseline: master
`51726c3`, whose Jenkins master build was green on 2026-12-01.

```bash
REDIS_URL=redis://127.0.0.1:6391 yarn turbo test test:app --concurrency=1 --force
yarn test:coverage
yarn lint
yarn build
yarn welsh:check
git diff --check
```

E2E: add the enrolment and batch-review journeys to existing specs, or one new spec, on a private-port config:
mock 3223, app 3323, Redis database 9. 3221/3222 belong to the upload and document-deletion suites, and 3000/3200
may be another session's. Run only the changed specs, and stop any containers started.

## Implementation Steps

### Task 1: The rule

- [x] Write `direction-notice.ts`: the case's referrals plus the case, giving nothing, or the direction to show
  (source live or previous system, decision, text, decided by and on, publication answer, count of other
  directions, link). Unit-test every state, both sources, null versus false, an empty text, two directions, and a
  migrated case with only previous-system fields.

### Task 2: Enrolment tab

- [x] Read referrals for the enrolment tab only, non-fatally. Render the notice and the `govukWarningText` on GET
  and on a refused POST.
- [x] Add content (en, cy mirror) and run `yarn welsh:extract`.
- [x] Template tests:
  - present or absent;
  - the warning only when the answer is true;
  - the "still set to publish" line only when `publishToLondonGazette` is true;
  - escaping;
  - the failed-read line;
  - other tabs make no referrals call;
  - axe passes with the warning drawn.

### Task 3: Gazette batch review

- [x] Read referrals for the reviewed case in the `review` phase, non-fatally, and render the same notice and warning
  above the checklist.
- [x] Tests:
  - the review shows it;
  - the selection list makes no extra calls;
  - a failed read still lets the review render with the failed-read line;
  - the review version and checklist behave as before.

### Task 4: E2E and documentation

- [x] Add e2e happy paths: an enrolment tab and a batch review of a case whose referral directs publication changes,
  showing the warning.
- [x] Update `CLAUDE.md`: a short section on the direction notice, its sources, and the no-extra-calls rule for the
  selection list.
- [x] Write a PR body noting the list-level indicator as a possible api follow-up.

## Success criteria

- Opening the Enrolment tab or reviewing a case for the Gazette shows the latest Master's direction, from the live
  referral or the previous system's fields. A direction to change the standard publication is a GOV.UK warning text,
  which also says when the case is still set to publish in full.
- No direction and no previous-system record means nothing is shown. A failed referrals read is visible and never
  breaks the page.
- No api or contract change. The other tabs and the batch selection list make no extra calls.
- All the validation commands are green.

## Pull request body

### Show the Master's direction on the Enrolment tab and in the Gazette batch review

api records a Master's direction and changes nothing else on the case, and the Gazette ready list reads only
`publishToLondonGazette`. So a caseworker could enrol a case, and a Team leader send it to the Gazette, without seeing
a direction such as "publish the last name only".

- **Rule** (`libs/deed-poll/src/referrals/direction-notice.ts`): the latest `Decided`/`Closed` referral's direction,
  with a count of any others. If there is none, a migrated case's previous-system decision and directions. Pure and
  unit-tested over every state, both sources, null versus false and empty text.
- **Enrolment edit tab**: the notice above the form, on GET and on a refused save. Referrals are read for this tab
  only.
- **Gazette batch review**: the same notice above one case's checklist. The selection list, its pages and the
  confirmation make no referrals call.
- A direction with changes to the standard publication is a GOV.UK warning text. It also says when the case is still
  set to publish in full. An unanswered (null) answer draws no warning and never reads as "No".
- A failed referrals read never breaks either page. It shows a line saying the directions could not be loaded, with a
  link to the Referrals tab.
- No api, contract, capability or mock-behaviour change. Nothing sets or clears `publishToLondonGazette`, and the
  checklist gains no gate.
- E2E: `yarn test:direction-notice` (mock 3223, app 3323, Redis database 9). Welsh is pending (`cy` mirrors `en`).

**Possible follow-up (api):** an indicator on the Gazette selection list itself, such as a "Master's direction" tag per
row. This needs api to publish the fact on the ready list's read model. Reading referrals per row here is ruled out.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
