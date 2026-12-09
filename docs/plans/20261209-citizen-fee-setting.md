# Plan: the Delivery Manager's citizen fee setting, and the read-only Fee reference (phase 2e, admin)

## Overview

Citizens will pay the application fee through GOV.UK Pay (Steve, 2026-12-08). The fee is a **Delivery Manager setting**
(Steve, 2026-12-08): deed-poll-api stores it as `feeAmountPence` on `GET`/`PUT /caseworker/process-settings`
(deed-poll-api PR #303, plan `docs/plans/20261208-govuk-pay-gateway.md`, decision 2): whole pence, 1 to 100,000, **null until a
Delivery Manager sets it**, optional on the PUT, and once set it cannot be unset. While it is unset **no citizen can start a
payment**, so this screen is what turns citizen payment on. This plan adds it to the settings page as a "Citizen fee"
section, beside "Drafts".

**Deploy after deed-poll-api #303** (merged 2026-12-09 as `1628be37`) and #304 in each environment. Where an older api is still
serving, the field is absent from the response; the section must say it is not available yet rather than fail, as the
Drafts section does.

**The Fee reference is read-only on an online case** (Steve, 2026-12-09; deed-poll-documentation ADR-0015). The GOV.UK
Pay payment ID shows in the existing **Fee reference** field of the **General** section of the application tab
(`libs/deed-poll/src/deed-poll/form-fields.ts`, `feeReference`). deed-poll-api writes it at submit and, in the same change
(api plan `docs/plans/20261209-fee-reference-from-payment.md`), refuses a change to it on an online case and lists it in a
new `readOnlyFields` array on the case details. Admin draws every field in that list read-only on the edit form (Task 3).
The rule is api's; admin never works out which cases are online.

**Out of scope:** the api's code, any other staff view of payment evidence, refunds, the web payment journey, and an
"unset the fee" move (the api refuses it).

## Context

The precedent is the Drafts section, plan `docs/plans/completed/20261202-citizen-2b-draft-retention-setting.md`, and every
file it touched is the pattern (read it first):

- Page and handlers: `src/service-settings/page.ts` (`saveDraftsSection`, the read side `storedDrafts`, `DraftsValues`, the
  error summary list), the route `src/pages/deed-polls/settings/drafts.ts` and `drafts.test.ts`, `index.ts`.
- Template: `src/pages/deed-polls/settings/index.njk` (the `#drafts` form with its hidden `revision`; the field at ~L249).
- Copy (`en` and `cy`): `src/service-settings/content.ts` (`draftRetentionDays*`, `draftsReload`).
- Form schema: `libs/deed-poll/src/settings/schemas.ts` (`draftsSettingsFormSchema`). Service:
  `libs/deed-poll/src/settings/service.ts`.
- Wire: `libs/deed-poll-api-client/src/api/wire.ts` (`PROCESS_SETTINGS_LIMITS`, the response and update schemas, the
  contract pin), `contract.test.ts`, and **`deferred-contract.json`**, which pins the api operations and schemas admin does not
  consume.
- Mock: `libs/deed-poll-api-client/src/mock/process-settings.ts`. e2e: `e2e-tests/tests/service-settings.spec.ts`.
- Gate: `requireCapability(MANAGE_PROCESS_CONFIG)` is already on `/deed-polls/settings`; nothing new.
- The api's spec for this change is **already generated**: `/Users/steve.newman/Documents/GitHub/deed-poll-admin-workspace/cft-workspace/.context/specs/openapi-304-091bc867.json`
  (raw SHA-256 `25a9159592925045b4fb12756ed803b0b9acdecbc019930329cff5444eb7ff9c`, 195,720 bytes), generated 2026-12-09
  from deed-poll-api PR #304's head `091bc867`, which is **unmerged**; #304 is based on master `1628be37`, which includes
  #303. Do not run the api's build. Measured against this repository's copy, the delta is: **two paths and three
  operations added** (`GET` and `POST /citizen/applications/{id}/payment`, `POST /citizen/applications/{id}/submit`),
  **three schemas added** (`PaymentResponse`, `SubmitApplicationResponse`, `DraftError`), **three schemas changed**
  (`ProcessSettingsResponse` gains `feeAmountPence`, nullable integer 1 to 100000; `UpdateProcessSettingsRequest` gains
  optional `feeAmountPence`, integer 1 to 100000, null refused; `CaseDetailResponse` gains required `readOnlyFields`, an
  array of strings), nothing removed.

## Decisions (implement these, do not revisit)

1. **A "Citizen fee" section** (`#fee`), posting to `/deed-polls/settings/fee`, with one field, "Application fee", entered in
   **pounds** and stored in **pence**, built as the Drafts section is built.
2. **The input** accepts `12`, `12.5` and `12.50` (optional pound sign and thousands commas are refused, not guessed at),
   from `0.01` to `1000.00`, and nothing else. Convert by string to whole pence with no floating point. A blank or invalid
   value is refused with the field's error. The stored value shows back as pounds and pence (`£13.00`).
3. **The hint says what the api does**: "The fee a citizen pays when they submit an application, in pounds. A change
   applies to payments started after it; a payment already started keeps the fee it began with. Citizens cannot pay until
   a fee is set. Once set, the fee can be changed but not cleared." `cy` mirrors `en` pending translation, as elsewhere.
4. **Unset is shown plainly.** While the stored fee is null the section shows a warning, "No fee is set. Citizens cannot
   submit an application until you set one." and an empty field.
5. **Optional on the wire** so admin can deploy before or after the api: `feeAmountPence` is `.nullish()` in the response
   schema; the section shows "not available yet" when the key is **absent** (an api without #303) and the "no fee set" warning
   when it is **null**. Do not conflate them. api sends the key as `null` while unset (Jackson's default inclusion; no
   `NON_NULL` on `ProcessSettingsResponse`), so a current api always draws the warning, never "not available".
6. **The PUT sends the fee only from this section**, and the other sections never send it (the api treats absence as
   unchanged), as the Drafts section does for `draftRetentionDays`. The fee section posts at the shared **process revision**
   and carries the stored processing window back as the hidden control the api's PUT needs, exactly as Drafts does; a stale
   revision shows the section's existing "reload" message.
7. **No new capability.** Delivery Manager only, through the page's existing gate.
8. **`readOnlyFields` is optional on the wire** (`z.array(z.string()).optional()`, read as `[]` when absent), so admin works
   against an api without it; `contract.test.ts` pins it to `openapi.json`. On the edit form a field named in it is drawn
   exactly as a `readOnly` `FieldDef` is (disabled, never replayed from a body, never in the patch), with the hint "This comes
   from the online payment and cannot be changed." (`en`/`cy`, `cy` mirroring `en`). The POST handler still reads no case
   first: a disabled control is absent from the body, and absent means omitted from the patch (see "Case edit form saves" in
   `CLAUDE.md`), so nothing new is needed there. If api refuses a crafted change with a 400 on `feeReference`, it renders
   through the existing field-error path. A refused save's redraw reads the case as it does today, and uses that read's
   `readOnlyFields`.

## Development Approach

- One task at a time. Commit after each. Copy the Drafts section's code and tests rather than generalising it.
- Run the validation commands in the **foreground**, one at a time. This repository's rules are in `CLAUDE.md` (never a bare
  `yarn test`, check lint's exit code, turbo `--concurrency=1`).

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. Redis must be running (`docker start deed-poll-redis`)
for the session suites. They must be green after every task.

```bash
yarn lint
yarn build
REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force
git diff --check
```

## Implementation Steps

### Task 1: Spec, wire, mock and service
- [x] Refresh `libs/deed-poll-api-client/openapi.json` from the spec named under Context (2-space JSON, then Biome; check it
  parses equal to the raw one) and record it in `SPEC-PROVENANCE.md` in the table's own style: the source is an **unmerged PR head** (#304 at
  `091bc867`), say so, and say to regenerate from #304's merge commit once it merges and note whether it is byte-identical.
  Record the delta above, and that `/citizen/applications/{id}/payment` and `/submit` are **deferred** (admin does not call them).
- [x] `deferred-contract.json`: pin the two new citizen paths and the three new schemas whole, as #293's were pinned, so the
  contract test's both-ways comparison passes and nothing calls them.
- [x] `wire.ts`: add `feeAmountPence` to the process-settings **response** schema as `.nullish()` (integer, 1 to 100000) and to
  the process-settings **update** schema as optional (integer 1 to 100000, **not** nullable); add `minFeePence: 1` and
  `maxFeePence: 100000` to `PROCESS_SETTINGS_LIMITS` and use them. Pin both bounds and the nullability to `openapi.json` in
  `contract.test.ts` beside the others.
- [x] The mock holds it, **default null (unset)**, and returns the key as `null` on the GET (present, not omitted, as api
  does). Add it to `OPTIONAL_INTS` in `mock/process-settings.ts` beside `draftRetentionDays`, which already gives api's
  behaviour: validated 1 to 100000 when sent, left alone when absent, null refused. Its reset restores null.
- [x] The domain `libs/deed-poll/src/settings/service.ts` carries it through (absent staying absent, null staying null), and a
  pure helper in `libs/deed-poll/src/settings` converts between the form's pounds text and pence (decision 2), with its own
  tests: `12`, `12.5`, `12.50`, `0.01`, `1000`, `1000.00` valid; `0`, `0.00`, `1000.01`, `12.505`, `-1`, `£12`, `1,000`, `1e2`,
  ` `, `abc`, `12.` and `.5` refused; and `1300` pence reads back `13.00`.
- [x] Tests beside each. (The refreshed spec makes `readOnlyFields` a `CaseDetailResponse` property, and the contract
  test compares property sets, so its optional wire field, strict-null pin and contract pin landed here; Task 3 still uses it.)

### Task 2: The Citizen fee section
- [x] `saveFeeSection` and the read side in `src/service-settings/page.ts`, the route `src/pages/deed-polls/settings/fee.ts`
  (POST saves, GET redirects to `#fee`), the form in `index.njk`, the copy in `content.ts` (`en` and `cy`), the form schema in
  `libs/deed-poll/src/settings/schemas.ts`, and the error-summary entry.
- [x] Tests as `drafts.test.ts` has: a valid save sends pence; invalid and out-of-range values; a blank value; a stale
  revision; the field absent from the api (not available yet); the field null (the warning); another section's save never sends
  `feeAmountPence`; a caller without `MANAGE_PROCESS_CONFIG` is refused. (The control is `feeAmount`, in pounds, mapped to
  `feeAmountPence`; the refusal is the area gate, which `app.test.ts` now names `/deed-polls/settings/fee` under.)

### Task 3: The read-only Fee reference, e2e and docs
- [x] `readOnlyFields` on the case detail wire schema and contract pin (decision 8; the wire field and pin landed in Task 1, and `buildEditView` reads the list off the case it is given, so no handler change or extra read was needed); `buildEditView` takes the case's list and
  `decorate` treats a listed field as `readOnly`. Find where the edit handlers pass the record to `buildEditView` and pass
  the list beside it; do not add a case read anywhere.
- [x] The mock: the case detail carries `readOnlyFields` (`[]` by default); seed one case as an online application with a
  made-up GOV.UK Pay-style ID in `feeReference` and `readOnlyFields: ["feeReference"]`, and have the mock's patch refuse a
  changed `feeReference` on it with api's 400 and sentence (decision 5 of the api plan), accepting the same value.
- [x] Tests: the listed field renders disabled with its value and the hint; an unlisted case's Fee reference is still an
  input; a save of that tab's other fields sends no `feeReference`; an absent `readOnlyFields` reads as none.
- [x] Extend `e2e-tests/tests/service-settings.spec.ts` to see the unset warning, set the fee and see it saved. That spec runs
  under `yarn test:gazette` (`playwright.gazette.config.ts`'s `testMatch`), not `yarn test:e2e`; run it that way by hand, and
  update `CLAUDE.md`'s count of the settings page's journeys in that suite. It is not a validation command. (Run by hand: all five settings journeys pass, the first one's tab list now including "Citizen fee".)
- [x] `docs/` and `CLAUDE.md` where the settings page's sections are listed, and what the fee does (none set means no citizen can
  pay; changing it never affects a payment already started). Say plainly that the Fee reference field is filled by the api at
  submit, and that admin only displays it.

## Success criteria

- A Delivery Manager can set and change the citizen fee in pounds; nobody else can reach the section; the page works with an
  api that does not have the field yet, and says plainly when no fee is set.
- Admin's copied spec matches the api's (the fee-reference PR's head, which includes #303), with the citizen payment and
  submit operations pinned as deferred.
- On an online case the Fee reference shows the payment ID read-only; on any other case it is editable as before.
- Every validation command is green.
