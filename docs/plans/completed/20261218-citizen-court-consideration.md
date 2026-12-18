# Plan: show staff what the applicant asked the court to consider (admin half)

## Overview

The online journey now asks the applicant "Is there anything you want the court to consider?" (deed-poll-web#150).
deed-poll-api#319 stores the answer on the case and publishes it on the case detail and saved-case responses:

- `citizenConsiderations`: the referral reasons the applicant ticked, as `ReferralReason` names drawn from
  `NonPublication`, `DomesticAbuse`, `SeparatedOrEstranged`, `DeclarantRequirementsNotMet` and `Other`. **Null**
  means the applicant was never asked (a paper or staff-created case, or an online application submitted before the
  question). **Empty** means they answered that there is nothing to consider.
- `citizenConsiderationDetails`: their own words, at most 1,000 characters. Null unless a reason was ticked.
- Uploaded evidence arrives as case documents under the new type "Evidence for a request to the court".

**Steve, 2026-12-17: "flag only".** Nothing is decided for the caseworker. api raises no referral and changes no
Gazette or referral field. Admin's job is to make the request **impossible to miss**, on the case page and on the
raise-a-referral page, so a caseworker refers the case when it needs it. This plan pre-ticks nothing and copies
nothing into a form.

## Context

| What | Where |
|---|---|
| Rules | `CLAUDE.md`, read first, especially "No data access layer", "Direction notice", "Citizen fee" (the precedent for an api-published fact on an online case), "Application deletion", "Case edit form saves"; `.claude/rules/backend.md`, `frontend.md`, `testing.md` (template test order), `e2e-testing.md` |
| Precedent plan | `docs/plans/completed/20261209-citizen-fee-setting.md` (spec refresh, `SPEC-PROVENANCE.md`, `deferred-contract.json`, wire, mock, seed) |
| The api half | deed-poll-api `docs/plans/completed/20261217-citizen-court-consideration.md` (api#319, branch head `434dc5c9`) |
| Spec | already generated from api#319's head: `/Users/steve.newman/Documents/GitHub/deed-poll-admin-workspace/cft-workspace/.context/specs/deed-poll-api-434dc5c9.json` (raw SHA-256 `e506044aaa5ea05944ea0d57c3e191cc9c067085508f5cfbc7b0c448c7a634d1`, 211,022 bytes). **Do not run the api's build.** |
| Adapter | `libs/deed-poll-api-client/openapi.json`, `SPEC-PROVENANCE.md`, `src/api/wire.ts` (`CaseDetailResponse`/`SavedCaseResponse` schemas ~L435, `DELETION_REFUSAL_CODE` ~L1598), `src/api/contract.test.ts`, `src/api/deferred-contract.json` |
| Mock and seed | `libs/deed-poll-api-client/src/mock/server.ts` (`SEEDABLE_CASE`, the Fee reference refusal ~L2853), `scripts/seed-local-cases.mjs` (KBDP2026-1010, the seeded online application) |
| Case page | `src/pages/deed-polls/[id].ts` and `src/pages/deed-polls/detail.njk` (the `awaitingConfirmation` inset text below the header is the placement pattern), `detail.njk.test.ts` |
| Raise a referral | `src/pages/deed-polls/[id]/referrals/new.ts` and `src/pages/deed-polls/referral-form.njk`, `referral-form.njk.test.ts` |
| Reason labels | `libs/deed-poll/src/referrals/referrals-view.ts` (`REFERRAL_REASON_LABEL`, the staff wording api's `label()` matches) |
| Application deletion | `src/pages/deed-polls/[id]/delete.ts` (`en` sentences per refusal code, `REFUSAL_CODES`), `delete.test.ts` |

## Decisions (implement these, do not revisit)

1. **Refresh `openapi.json` wholesale from the spec above**, recorded in `SPEC-PROVENANCE.md` as the fee plan did:
   source, date, hash, how it was made, and the parsed delta against the current copy. The delta is larger than this
   feature because admin's copy predates api#315 (citizen evidence) and the citizen dashboard. Measured on 2026-12-18:
   - **Four operations added:** `POST /caseworker/citizen-evidence/{id}/retry` and the three citizen document
     operations (`GET`/`POST /citizen/applications/{id}/documents`, `DELETE …/{documentId}`).
   - **Five schemas added:** `CitizenDocumentResponse`, `CitizenEvidenceError`, `CitizenEvidenceResponse`,
     `CitizenNextStep`, `DocumentError`.
   - **Six schemas changed:**
     - `CaseDetailResponse` and `SavedCaseResponse` gain the two fields.
     - `CaseDetailResponse.readOnlyFields`'s description now always names them.
     - `DeletionError.code` gains `CITIZEN_EVIDENCE_UNRESOLVED`.
     - `DraftError.code` gains `HOLDS_PAYMENT`.
     - `ApplicationResponse` and `ApplicationSummaryResponse` change.
   - **Five operations changed** (descriptions and responses, including application deletion's 409).
   - **Nothing removed.**

   Every added operation and schema admin does not call is **deferred**: pinned whole in `deferred-contract.json`,
   never called or mocked. The staff retry screen is its own later plan. Recompute the delta yourself and record what
   you measured, not this list, if they differ.
2. **`citizenConsiderations` and `citizenConsiderationDetails` are `.nullish()` on the wire.** That covers an api without
   #319, and a spec that types the array as non-null while api sends `null`. The array's members are
   `z.enum` of the five reasons in api's order, pinned by `contract.test.ts`. Admin reads absent and null alike: there
   is no request to show.
3. **Neither field is in admin's field catalogue or any edit tab.** Nothing can write them, and api lists them in
   `readOnlyFields` anyway. The edit form, saved queries and the case list are unchanged. The mock refuses a PATCH or
   create naming either, with a 400 on that field in api's words, as it refuses a changed Fee reference.
4. **The case page shows the request directly below the header**, beside the `awaitingConfirmation` inset (before
   "What next?"), and only when `citizenConsiderations` is a non-empty list.
   - It is a `govukInsetText` holding an `h2` "The applicant has asked the court to consider something".
   - Below the heading, the reasons as a list in api's order, using `REFERRAL_REASON_LABEL` (the staff wording,
     e.g. "Non-publication request"). Do not restate the labels.
   - Then "In their words:" and the details, escaped, with line breaks kept (`white-space: pre-line` via an existing
     GOV.UK-compatible class, or split into paragraphs; no `| safe` on applicant text).
   - Then the sentence "Nothing has been referred. If this needs a Master, refer the case." The words "refer the case"
     link to the raise-a-referral page, and the link appears only where the page already offers that action.
   - Then "Any evidence they uploaded is on the Documents tab as 'Evidence for a request to the court'." This sentence
     is fixed text: the page does not count the documents.
   - An empty list (they said nothing) and null show nothing. Building the panel is a pure function in
     `libs/deed-poll` (for example `buildCitizenRequest(record)`), unit-tested, returning null or the panel's model.
     The template only draws it.
5. **The raise-a-referral page shows the same panel** above "Why are you referring this case?", from the case the page
   already reads (or one read on GET, if it reads none today, but never an extra read on POST beyond what a refused
   POST already does). It does not change the form: no box pre-ticked, nothing copied into `notes`. One partial
   (`deed-polls/citizen-request.njk`) draws the panel on both pages.
6. **Application deletion gains `CITIZEN_EVIDENCE_UNRESOLVED`**, which api#315 already sends: "Evidence the applicant
   uploaded online has not finished being added to the application, so it cannot be deleted yet. Try again later."
   Add it to `en`, to `REFUSAL_CODES` and to the wire's `DELETION_REFUSAL_CODE` in api's order. `delete.test.ts` already
   pins the list to api's vocabulary.
7. **The mock and seed.**
   - The mock stores and returns both fields like any case data, defaulting to absent.
   - `yarn mock:seed` gives KBDP2026-1010, the seeded online application, `citizenConsiderations:
     ["NonPublication", "DomesticAbuse"]`, a two-line synthetic `citizenConsiderationDetails`, and one supporting
     document under "Evidence for a request to the court".
   - Add that document type to the mock's document types if it is not already listed. Use api's fixed id
     `052f5cf9-2a97-50d6-b868-26956c12dfdf` and any case type.
8. **Copy:** `en`, with `cy` mirroring it (the app's convention, so `yarn welsh:check` lists it for translation).
9. **Unchanged:** the judicial views (api does not send the fields there), the Gazette pages, the case list, MI and
   emails. Deploy order is api#319, then web#150, then this.

## Out of scope

Pre-ticking referral reasons or pre-filling notes from the applicant's answer; a case-list tag or filter (api publishes
the fields on the detail only); the citizen evidence retry screen; Welsh translation.

## Development Approach

- One task at a time, in order. Commit after each, with a message naming the task.
- Run the validation commands in the **foreground**, one at a time; never a bare `yarn test` (see `CLAUDE.md`), turbo
  with `--concurrency=1`, and check lint's exit code.
- Do not move `dist/` aside or clear the turbo cache by hand; use `--force` as below.
- Do not start servers or containers. Redis is already running for the session suites; if it is not, stop and record
  it. e2e is run by hand after the plan, not by this plan.
- Test data is synthetic. Never log case data.
- After each task, add a **`Done as:`** note recording what differed from the plan and any test count change.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force
git diff --check
```

## Implementation Steps

### Task 0: Baseline
- [x] Run every validation command on this worktree (fresh `origin/master` plus the plan commit) and record that each is
  green and the test counts. If any is red, stop and report it.

Done as: all four green on `cc857ef` (2026-12-18). `yarn lint` exit 0 (778 files, one Biome config-migration info);
`yarn build` 8/8 tasks; the turbo test run 8/8 tasks with no skipped tests (Redis reachable): app 4,282 (213 files),
deed-poll 2,125 (86), deed-poll-api-client 1,781 (27), cloud-native-platform 156, express-govuk-starter 136,
express-session-postgres 85, simple-router 45, express-session-redis 7; `git diff --check` clean. No code changed.

### Task 1: Spec, wire, deferred contract, mock
- [x] Decisions 1, 2, 3 and 6's wire half: `openapi.json` (2-space JSON, then Biome, parsed equal to the raw artefact),
  `SPEC-PROVENANCE.md`, `deferred-contract.json`, `wire.ts`, `contract.test.ts`.
- [x] Decision 7: the mock and the seed; mock tests for the fields' read-back, the PATCH/create refusal and the seed.

Done as: the hash and size matched (`e506044a…`, 211,022 bytes), and the measured delta matched Decision 1's list exactly
(now 68 paths, 93 operations, 124 schemas; `ApplicationSummaryResponse` also newly requires `action`, `deletable`, `id`,
`paid` and `status`). `deferred-contract.json` was regenerated from the spec for every deferred key, so the changed
`/citizen/applications*` operations and `ApplicationResponse`, `ApplicationSummaryResponse` and `DraftError` are re-pinned
whole beside the four new operations and five new schemas. The wire's reason list is a new `CITIZEN_CONSIDERATION` in
`wire.ts` (not exported from the package; Task 2 reads the type off the case), pinned to the items enum and to being a
subset of `REFERRAL_REASON`. What differed from the plan:
- **Decision 6's page half landed here, not in Task 3.** `delete.test.ts` already requires a sentence for every
  admission code in `DELETION_REFUSAL_CODE`, so adding the code to the wire made it fail. The plan's sentence went
  into `delete.ts`'s `en` and `REFUSAL_CODES` in api's order to keep the suite green. The mock's
  `application-deletions.ts` needed api's own words for it too, from `DeletionRefusal.java`, or the build failed.
  Task 3 still owns any test of its own for it.
- **The mock lists the two citizen answers in `readOnlyFields` on every case**, after any seeded `feeReference`, as
  api's `OnlineCaseFields.readOnly` does (the spec's description says "then always"). The refusal is api's
  `CITIZEN_ANSWER_REFUSAL`, "This is the applicant's own answer from their online application and cannot be
  changed.". It is checked on the raw body before the parse, one error per named field, null included, on both create
  and patch, as api's `DeedPollSchemas.parse` does.
- **The seed keeps KBDP2026-1010 out of the referral phase.** It was the first referrable case, so it got a `Decided`
  referral with a confirmation wait, and a case with a live referral cannot have another raised. Task 3's e2e
  follows "refer the case" on it. The referral phase now starts at KBDP2026-1020, and every other count is unchanged.
  The evidence goes up through the contract's multipart upload (a JSON seed cannot carry bytes), and the seed now exits
  non-zero unless the case reads back with its answers, the evidence and no live referral.
- **No automated test runs the seed script.** It imports `@hmcts/deed-poll`'s `dist`, which `test:app` does not build
  first. The mock tests cover what it relies on (HTTP seeding of both fields, the evidence type under api's fixed id,
  an upload under it). The script was run once by hand against an in-process mock on a private port: exit 0, 57
  cases, every existing count as before.
- Test counts: deed-poll-api-client 1,781 → 1,790; every other package unchanged (app 4,282, deed-poll 2,125).

### Task 2: The panel on the case page and the raise-a-referral page
- [x] Decisions 4 and 5: the pure builder with its unit tests (null, empty, each reason, multi-line text, text with
  markup characters shown escaped), the partial, and both pages.
- [x] Template tests, in `testing.md`'s spread order: the panel draws only for a non-empty list, lists the labels in
  api's order, escapes the text and keeps its line breaks, and the referral form's controls are unchanged (nothing
  ticked, `notes` empty). Axe over the case page in jsdom, as `management-information/index.njk.test.ts` does.

Done as: `buildCitizenRequest` (`libs/deed-poll/src/referrals/citizen-request.ts`, exported) returns null for a null,
absent or empty list, or `{ reasons, detailLines }`: the labels from `REFERRAL_REASON_LABEL` in the order api sent them,
and the applicant's words split at each line break, trimmed, with blank lines dropped. The template draws one escaped
paragraph per line, so the line breaks survive with no `| safe`. The words follow the direction notice's shape:
`src/citizen-request/content.ts` (`en`, `cy` mirroring it) and `panel.ts` (`citizenRequestPanel(record, locale,
referHref)`), so both pages share one copy, and `src/citizen-request` is added to the Welsh extractor's `INCLUDE`. The
partial `deed-polls/citizen-request.njk` is a `govukInsetText` (`data-citizen-request`). What differed from the plan:
- **"refer the case" links only on the case page, and only when `referrals.offerRaise`**, so the panel offers no raise
  while a referral is live or the referrals read failed. On the raise-a-referral page it is plain text, since the page
  is the link's target. The sentence "Nothing has been referred" stays fixed, as Decision 4 says, although it is not
  strictly true of a case with a live referral raised by staff. Worth a wording check with the business.
- "In their words:" is drawn only when a reason came with words.
- The raise page reads the case it already reads on every render (GET and a refused POST), so no read was added.
- Test counts: deed-poll 2,125 → 2,137; app 4,282 → 4,297; deed-poll-api-client 1,790 unchanged.

### Task 3: Application deletion, e2e spec and docs
- [x] Decision 6 in `delete.ts` and its tests.
- [x] One e2e spec (`e2e-tests/tests/citizen-request.spec.ts`): a caseworker opens the seeded KBDP2026-1010, sees the
  panel and its reasons, follows "refer the case" and sees the panel above an unticked reasons list; axe on both
  pages. Write it; do not run it (it is run by hand after the plan).
- [x] `CLAUDE.md`: a short "Citizen court consideration" section (what the fields mean, null versus empty, flag only,
  where the panel is drawn and from which builder, the deletion code, the deferred operations, deploy order).

Done as: the sentence and `REFUSAL_CODES` entry were already in `delete.ts` from Task 1, so this task added
`CITIZEN_EVIDENCE_UNRESOLVED` to `delete.test.ts`'s per-code refusal table (its heading, its own sentence, no api prose,
no resubmit). What differed from the plan:
- **The e2e spec seeds its own case** through `POST /__mock/cases` with KBDP2026-1010's answers, rather than opening
  the seeded KBDP2026-1010: the default e2e config's mock starts empty unless `yarn mock:seed` was run by hand. It runs
  in `yarn test:e2e` (it raises nothing, so it moves no shared count) and adds a Welsh toggle check on the raise page.
  Written and listed by Playwright (`--list`), not run.
- Test counts: app 4,297 → 4,298; every other package unchanged (deed-poll 2,137, deed-poll-api-client 1,790).

## Success criteria

- A case whose applicant ticked a reason shows the request, in staff wording and their own words, at the top of the
  case page and on the raise-a-referral page. A case with none, or never asked, shows nothing.
- Nothing is pre-filled, nothing is written, and the edit form is unchanged.
- An application with unresolved citizen evidence gets a sentence, not an error page, when a Delivery Manager tries to
  delete it.
- Every validation command green.

## After ralphex (2026-12-18, by hand)

- **ralphex stopped after its first review**, which fixed its findings in `b22441c` and then signalled `TASK_FAILED`
  instead of starting a second pass, so no external review ran in it. All validation commands were re-run by hand on
  that result and were green (app 4301, deed-poll 2137, api-client 1790).
- **e2e, run by hand** (Redis and `deed-poll-idam` started for the run, `yarn idam:users`, this worktree's mock on 3200
  and app on 3000, ports free first, all stopped afterwards): `yarn test:e2e --workers=1` 56 passed and the new
  `citizen-request.spec.ts` failed on `aria-allowed-attr: #urgency-2`, govuk-frontend's `aria-expanded` on the urgency
  radio that `deed-polls.spec.ts` already waives on this form. The spec now waives that rule and element only
  (`4839066`), and passes.
- **External review** (Copilot `gpt-6.1-sol`, whole branch against fresh `origin/master`): the spec copy parses equal to
  the artefact and the recorded delta is accurate. One finding, fixed: decision 4's "Nothing has been referred" would
  stay on the case page after a caseworker raised a referral. The sentence is now "This does not raise a referral by
  itself. If it needs a Master, refer the case."
- **Not done** (the first review's minor items, left as judged): no handler test pins the `citizenRequest`/`referHref`
  values `[id].ts` and `referrals/new.ts` pass (the template tests and the e2e journey cover what is drawn).
