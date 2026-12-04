# Plan: the Gazette publication choice on the Enrolment tab, its tag, and what the review says will be withheld — Admin

## Overview

Status: in progress (Tasks 1 and 2 done).

The business asked for a per-case choice of what goes to the Gazette, so nothing is published that should not be. Steve
agreed the design on 2026-12-04, and the api half is merged (hmcts/deed-poll-api#294, `31ec96b`). This is the **admin
half**. **Deploy order: api#294 first, which is already merged; confirm it is serving on every replica before this app.**

What the api now does (read its `CLAUDE.md` paragraph "A case's Gazette publication is a three-way choice"):

- `gazettePublication` is `Publish`, `DoNotPublish` or `Customise`. It is derived and writable: api derives it from
  `publishToLondonGazette` and a stored `gazetteCustomised`, and a write sets both.
- `gazetteDetails` is the list of sheet columns to publish under Customise, as fixed codes 1 to 27.
- An unticked detail is a **blank cell** on the Gazette sheet. The template and layout do not change.
- For a **transgender minor** the old and new first and middle names are **always blank**, whatever is chosen or
  ticked. Adult Transgender has **no** automatic rule: the caseworker unticks the first names under Customise, after
  the Master's direction.
- `gazetteWithheld`, on the **case detail response only**, is the list of case field names whose cells will be blank
  on this case's sheet. api computes it with the same rule the sheet uses, so **admin never restates the rule**.
- Customise with nothing usable ticked, or a number that is not a sheet column, is a 400 on `gazetteDetails`.
- Sending `publishToLondonGazette` together with a contradicting `gazettePublication` is a 400. **So the case form must
  stop posting `publishToLondonGazette` once it posts the choice.**

What this plan builds, in the business's words and Steve's decisions:

1. **The Enrolment tab** gains, **under "Days received to enrolled"**, the three-way choice with the hint "Please tick
   the option that applies for publication in The Gazette": *Publish in The Gazette*, *Do Not Publish in The Gazette*,
   *Customise publication in The Gazette*. Under Customise, a conditional reveal lists the details to publish, with the
   hint "If Customise publication is selected, please tick the details that should be published in The Gazette".
   The existing "Publish to Gazette" tick-box on the **Referral to Master** tab goes (Steve: "Let's move it").
2. **Only what is relevant to the type is offered.** A minor's list has no marital status and no applicant address. A
   transgender minor's list also omits the four first and middle name ticks, with a sentence saying why.
3. **Customise with nothing ticked is refused**, on the field, before any api call, in api's own sentence.
4. **A "Customised publication" tag** on the Gazette ready list and the batch selection list, beside the reference,
   next to the existing "Master directed changes" tag (a row may carry both).
5. **A panel on the per-case batch review** saying what will be left blank on the sheet, from `gazetteWithheld`, or that
   everything will be published. It informs the reviewer and gates nothing.

## Context

Planning baseline: admin master `5fa0d7f`. Fetch and record the execution SHA. Read `CLAUDE.md` in full, especially
"Case edit form saves" (absent versus empty, what each field kind may send, the checkbox exception, nullable-boolean
radios, redraw rules), "Direction notice" (the batch review's loader and the no-extra-reads rule), the Gazette area
paragraphs, "No data access layer", and `.claude/rules/*.md`.

**The spec to copy in:** `/tmp/aspen-spec/openapi-31ec96b.json`, SHA-256
`d5f3fd88a46287215494c0a500649bfc9d934262c327e612f12ecf99644bf186`, generated from api merge commit
`31ec96b0aed0049e11fa273e9d712d7c6a7cc131` (#294) with
`OPENAPI_OUTPUT_PATH=… ./gradlew integration --tests '*OpenAPIPublisherTest' -I <workspace>/.context/scripts/no-checkstyle.gradle --rerun`.
`src/main` of that commit is identical to the PR head `4073b8575385539e51423ee7fc9f7b9a2c54e378`. If the file is
missing, regenerate it from that commit in a throwaway detached api worktree, never one ralphex is using.

**This is a full refresh, not only #294.** Admin's copy predates two other merged api changes, so the parsed delta
against it (measured 2026-12-04) is:

- **Added paths and schemas, which admin does not adopt:** `GET`/`POST /caseworker/gazette-notices/{batchId}/resends` and
  `…/resends/{resendId}` (api#292, Gazette resend); `/citizen/applications` and `/citizen/applications/{id}` (api#293,
  citizen drafts); schemas `GazetteResendsResponse`, `GazetteResendResponse`, `ResendGazetteRequest`,
  `CreateApplicationRequest`, `SaveApplicationRequest`, `ApplicationResponse`, `ApplicationSummaryResponse`, `JsonNode`.
  Admin must not call any of them. Follow exactly how earlier refreshes treated operations admin does not use (read
  `SPEC-PROVENANCE.md`'s history and `contract.test.ts`), and keep every contract test green.
- **Changed schemas from #294:** `CaseDetailResponse` gains `gazettePublication`, `gazetteDetails`, `gazetteWithheld`;
  `CaseSummaryResponse` and `SavedCaseResponse` gain `gazettePublication` (and the saved case `gazetteDetails`);
  `CreateCaseRequest` and `UpdateCaseRequest` gain `gazettePublication` and `gazetteDetails`. Ensure the saved-case
  and create/update wire shapes follow the spec exactly.
- **Changed schemas from #292 and #293, not ours:** `GazetteError.code` gains `BATCH_NOT_SENT`, `FILES_UNAVAILABLE`,
  `RESEND_IN_PROGRESS` (admin's enum for it must accept them without breaking how it renders a Gazette refusal;
  admin has no resend page, so an unknown-to-the-page code takes the existing generic path); `GazetteStatusResponse`
  gains `filesAvailableUntil` and `resendCount`; `ProcessSettingsResponse` and `UpdateGazetteSettingsRequest` gain an
  **optional** `draftRetentionDays` (1 to 90; "absent leaves it unchanged, null is refused"). **Admin's service
  settings save must keep working and must not send it**; pin that with a test, and do not add a field for it.
- Two operation descriptions changed (`GET /caseworker/cases`, `GET`/`PUT /caseworker/process-settings`).

Write the file formatted as the current one is (2-space JSON, then Biome, parsed equal to the raw artefact), and add a
`SPEC-PROVENANCE.md` entry in the file's style with the source commit, date, SHA-256, how it was generated and the
measured delta above. Include "api#294 merged as `31ec96b`; `git diff 4073b85 31ec96b -- src/main` is empty".

Read before designing the tasks:

- `libs/deed-poll-api-client/src/api/wire.ts` (the case response schemas, `STRICT_RESPONSE_PROPERTIES` and its comment
  on what is strict and why), `…/api/contract.test.ts`, `…/mock/server.ts` (case create/patch, `toSummary`, `toSaved`,
  detail building, `publishToLondonGazette` at ~367, ~2473, ~2812 and the `readyForPublication` filter at ~859) and its
  tests.
- `libs/deed-poll/src/deed-poll/form-fields.ts` (`ENROLMENT_TAB`, and the Referral tab's `publishToLondonGazette` at
  ~303), `FieldDef`, `edit-view.ts` (`decorate`), `form-input.ts` (`readFieldInput`), `form-payload.ts`,
  `form-validation.ts`, `deed-poll-validation.ts` (`getFieldRules`, whose third argument hides "Date notice sent to
  Gazette" and which callers feed from `publishToLondonGazette`), `enums/dynamics-values.ts` (the label maps and how
  `iShall` is keyed) and the tests beside each.
- `src/pages/deed-polls/edit.njk` (how each field kind renders: nullable-boolean radios, the minor-details
  conditional reveal, `multiselect` checkboxes) and `src/pages/deed-polls/[id]/edit/[tab].ts`.
- `src/pages/deed-polls/gazette/{index,batch}.{ts,njk}` and the `.njk.test.ts` files, as #441 left them (the "Master
  directed changes" tag and its tests), `libs/deed-poll/src/deed-poll/list-view.ts` (`buildCaseList`), and
  `src/direction-notice/` (`loadDirectionNotice`, `deed-polls/direction-notice.njk`, how the review draws it).
- `e2e-tests/tests/gazette.spec.ts` and `e2e-tests/playwright.gazette.config.ts` (what #441 added).
- The conditional-reveal waiver `UPSTREAM_RADIO_REVEAL` (govuk-frontend sets `aria-expanded` on the radio, which axe
  reports as `aria-allowed-attr`), used by `judicial.spec.ts` for the Master's decision.

## Design decisions

**Wire types: strict where silence would be unsafe.** This is a privacy control, so a missing value must never read as
"publish everything". `gazettePublication` and `gazetteDetails` on the case **detail and saved-case** responses, and
`gazetteWithheld` on the detail, are strict (a response missing one is a contract failure, shown as the existing
"could not be loaded" state rather than as an empty panel); document why in `wire.ts`. On the **summary**,
`gazettePublication` is nullish and means "no tag" when absent, because the tag is only a pointer to the review.

**The mock restates api's behaviour once, pinned by tests,** exactly as it does for the direction flag: derive
`gazettePublication` from `publishToLondonGazette` and a stored customised flag; accept `gazettePublication` in create
and patch (a contradicting `publishToLondonGazette` is a 400 on `gazettePublication`); clear and trim as api's gate
does (Do not publish clears both, Publish clears the ticks, Customise drops ticks the type cannot publish, which
for a transgender minor includes codes 5, 6, 8 and 9); refuse Customise with no usable tick and any code outside 1 to
27 with a 400 on `gazetteDetails`, in api's sentences ("Tick at least one detail to publish, or choose Do not
publish." and "Choose the details to publish from the list."); and compute `gazetteWithheld` on the detail. The code
to column map is api's: 1 Display reference, 2 Date of application, 3 Date enrolled, 4 Type, 5 New forename, 6 New
middle name, 7 New surname, 8 Old forename, 9 Old middle name, 10 Old surname, 11 Marital status, 12 Nationality,
13 Section, 14 Section (Other), 15 to 19 the applicant's building, address lines 1 and 2, town/city and postcode, 20
to 26 the representative's name, company, building, address lines 1 and 2, town/city and postcode (api's labels order
them Name, Company, Building number/name, Address line 1, Address line 2, Town/City, Postcode), 27 Email. A minor's
sheet has no 11 and no 15 to 19. `publishToLondonGazette` stays stored and drives the mock's ready list and the
notice-date clearing, as in api.

**The form.**

- The choice is **three radios**, not a select, labelled in the business's words, with the hint above. The Customise
  option carries a **conditional reveal** of the details, as the Master's decision does for the Gazette answer (reuse
  that pattern and its axe waiver by rule and element).
- The details are checkboxes under the business's own headings, all posting as the one control `gazetteDetails` with
  api's codes as values: ungrouped (Display reference, Date of application, Date enrolled, Type, Marital status);
  **Names** (the six); **Applicant address and contact details** (Email first, then the five address parts);
  **Nationality** (Nationality, Section, Section (Other)); **Representative address and contact details** (the seven).
  Labels are admin's own short ones under those headings (for example "Postcode"), held in `dynamics-values.ts` beside
  the other option sets, keyed by the code.
- **Type decides what is offered**, as `getFieldRules` already decides which fields exist: a minor's list omits Marital
  status and the five applicant address parts; a transgender minor's list also omits codes 5, 6, 8 and 9 and shows
  "First and middle names are never published for a transgender minor." (en, cy mirrors en). This restates which
  columns a minor's sheet has, which is a presentation rule; **api stays authoritative**: it drops any other tick, and
  the review panel shows api's own `gazetteWithheld`. Pin the restatement with a test that names the codes, and say in
  its comment that api's `GazettePublicationRule` is the source.
- **Choice and ticks are one decision.** A save with Customise and no tick is refused by `collectFormErrors` on
  `gazetteDetails`, in field order, before any write, with api's sentence (an English-only domain string like the other
  form messages). An api 400 on `gazetteDetails` or `gazettePublication` renders against the same fields. A value the
  rendered form could not have sent (an unknown choice, a code outside 1 to 27, a repeated or bracketed value) is a
  field error and no write, as `readFieldInput` already does for every other kind.
- **The stored value redraws.** The radios check from `gazettePublication` and the ticks from `gazetteDetails`, computed
  in the view model, never in the template; a refused save redraws exactly what was submitted.
- **The case form stops posting `publishToLondonGazette`.** Take it off the Referral tab and out of the editable
  fields (keep it in the wire types and the mock, and keep it formatting wherever the catalogue needs it; follow the
  catalogue-versus-form split in CLAUDE.md). `getFieldRules`'s publish argument is now `gazettePublication !==
  "DoNotPublish"`, so "Date notice sent to Gazette" still hides for Do not publish. A test must prove neither tab's
  save sends `publishToLondonGazette`, because api refuses a contradicting pair.
- The read-only case view shows the choice and, under Customise, the ticked details by label (add the code map to the
  formatting option sets so the Enrolment tab and any export read them).

**The two lists.** A row whose summary says `gazettePublication === "Customise"` shows a "Customised publication" GOV.UK
tag beside the reference (a different colour from "Master directed changes", words as well as colour), next to the
Master tag when both apply. No extra reads, no gating. A transgender-minor case that is plain Publish shows no tag here
(the summary carries only the choice); the review panel is where that rule is visible. State that limit in `CLAUDE.md`.

**The batch review panel.** The per-case review already holds the case detail (it reads it for the checks and for the
direction notice), so the panel adds **no read**. It sits beside the direction notice and says either "Everything on
the sheet will be published for this case." or "These details will be left blank on the Gazette sheet:" followed by the
labelled list from `gazetteWithheld` (labels from the case field catalogue, no code in the markup). It draws for every
reviewed case, including a transgender minor with no Customise. It informs and gates nothing: no new check, no change
to selection, confirmation or send. A failed or unreadable case read already ends the review, so there is no "could not
be loaded" state to add.

**Welsh.** New page strings are `en`/`cy` pairs with `cy` mirroring `en`; run `yarn welsh:extract` so the translation
request CSV lists them, and keep `yarn welsh:check` green. Field and option labels in `form-fields.ts` and
`dynamics-values.ts` are English-only domain strings like the others.

## Development Approach

- Spec, wire types and the mock first, with the mock pinned by tests against api's rule, then the form, then the lists
  and the panel.
- Every changed page gets a template test (`.njk.test.ts`, content pair spread first) and axe in jsdom with
  `color-contrast` disabled, plus the Playwright axe check in the journey.
- Do not add a read, a gate or a new check to the batch flow. Do not call, adopt or mock api's resend or citizen
  operations.
- Never edit `libs/deed-poll-api-client/openapi.json` by hand; it is the copied artefact.
- Update `CLAUDE.md` (the Gazette and "Case edit form saves" sections) and `README.md` where the Gazette tab or the
  `test:gazette` journeys are described.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time, and never bare `yarn test`. They must be green
after every task. Start a private Redis first and leave it running until every task is done:
`docker run -d --rm --name ralphex-redis-gchoice -p 127.0.0.1:6395:6379 redis:7-alpine`. If Docker cannot start it,
**stop and report** rather than skipping the Redis suites. Baseline: master `5fa0d7f`.

```bash
REDIS_URL=redis://127.0.0.1:6395 yarn turbo test test:app --concurrency=1 --force
REDIS_URL=redis://127.0.0.1:6395 yarn test:coverage
yarn lint
yarn build
yarn welsh:check
git diff --check
```

Run `yarn npm audit --recursive --environment production` once at the end and report what it says.

E2E: extend the existing Gazette journeys (`yarn test:gazette`: mock 3216, app 3316, Redis 6316 database 1, local IDAM
5556) and run it before marking the e2e task done. It needs `docker start deed-poll-idam`, `yarn idam:users`, and a
Redis on 6316 (start `docker run -d --rm --name ralphex-redis-gchoice-e2e -p 127.0.0.1:6316:6379 redis:7-alpine` and
stop it afterwards). If it cannot run, say so plainly and do not mark the task done.

**Never write the literal failure-signal word in prose**, even to say a task did not fail. ralphex reads the bare word
as the signal and stops the run.

## Implementation Steps

### Task 1: Contract, wire types and mock

- [x] Copy in the spec, add the `SPEC-PROVENANCE.md` entry, update the wire types and strict-property lists as designed,
  and keep `contract.test.ts` green, handling the unrelated additions as described. Prove the settings save still
  sends no `draftRetentionDays`.
- [x] Make the mock derive, accept, clear, refuse and publish `gazettePublication`, `gazetteDetails` and `gazetteWithheld`
  as designed, with tests for each rule: every type against each choice, the transgender-minor columns, ticks the
  sheet lacks, empty Customise, unknown codes, a contradicting `publishToLondonGazette`, and the old boolean alone.

### Task 2: The Enrolment tab

- [x] Add the fields, labels and the code map; render the radios with the conditional reveal and the grouped
  checkboxes; compute checked state in the view model; hide what the type cannot publish and show the
  transgender-minor sentence.
- [x] Add the local validation and the redraw rules, drop `publishToLondonGazette` from the Referral tab and its
  posted fields, feed `getFieldRules` from the choice, and update the read-only view's formatting.
- [x] Tests: handler and template tests through the real edit handler (an unchanged save writes back exactly what is
  stored; a refused save redraws as submitted; neither tab posts `publishToLondonGazette`), and axe.

### Task 3: The lists and the review panel

- [ ] Carry `gazettePublication` on `CaseListRow` and draw the "Customised publication" tag on both lists, with
  template tests (only on Customise, in words, beside the Master tag, no extra reads) and axe.
- [ ] Add the review panel from `gazetteWithheld` with template tests (nothing withheld, a Customise case, a
  transgender minor, long lists) and a test that the review makes no read beyond today's. Add the content with
  `cy` mirroring `en`, then `yarn welsh:extract`.

### Task 4: E2E and documentation

- [ ] Extend the Gazette journey: a caseworker chooses Customise on the Enrolment tab, ticks some details and saves;
  an empty Customise shows the field error; a Team leader sees the tag on the ready list and the selection list and
  the review panel names the withheld details; a transgender minor's review names its four first-name details with no
  Customise; the Referral tab no longer offers the tick-box. Run `yarn test:gazette`.
- [ ] Update `CLAUDE.md` and `README.md` as above, and write a PR body that states the deploy order (api#294 first,
  merged) and the unrelated spec additions.

## Success criteria

- A caseworker can set Publish, Do not publish or Customise from the Enrolment tab, ticking only the details the case's
  type can publish, and Customise with nothing ticked is refused before any write.
- The "Customised publication" tag shows on both Gazette lists for a Customise case, and the review says exactly what
  will be left blank, including the automatic rule for a transgender minor, from api's own list.
- The Referral tab no longer has the tick-box, and no save posts `publishToLondonGazette`.
- No new api reads; nothing gates selection, review, confirmation or send.
- The service settings save still works against the refreshed spec and sends no `draftRetentionDays`.
- All the validation commands are green with the Redis suites run, and `yarn test:gazette` has passed.
