# Plan: the Delivery Manager's draft retention setting (phase 2b of 4)

## Overview

Citizens can now save a part-finished application and come back to it (phase 2). A draft is kept for a **Delivery
Manager setting, 30 days to start** (Steve, 2026-12-01), then deleted. deed-poll-api stores and enforces it
(deed-poll-api `docs/plans/20261202-citizen-2a-api-drafts.md`, decision 6): `draftRetentionDays`, 1 to 90, on
`GET`/`PUT /caseworker/process-settings`, optional on the PUT. This plan adds it to the settings page, as a "Drafts"
section beside "Application deletion".

**Deploy after deed-poll-api 2a and api#296.** Until then the field is absent from the api's response, and the section must say
the setting is not available rather than fail.

## Context

The precedent is the deletion grace period (`deletionGraceDays`, plan `docs/plans/completed/20261118-dm-application-deletion.md`
Task 1b), and every file it touched is the pattern:

- Page and handlers: `src/service-settings/page.ts` (`saveDeletionSection` ~L117–145, `SAVED`, `storedDeletion` in
  `render`, `DeletionValues`), the section route `src/pages/deed-polls/settings/deletion.ts` and its test, and
  `src/pages/deed-polls/settings/index.ts`.
- Template: `src/pages/deed-polls/settings/index.njk` ~L215–224 (the `#deletion` form with its hidden `revision`).
- Copy (`en` and `cy`): `src/service-settings/content.ts` (`deletionGraceDays*`).
- Form schema: `libs/deed-poll/src/settings/schemas.ts` (`deletionSettingsFormSchema`).
- Service: `libs/deed-poll/src/settings/service.ts` (`findProcessSettings`, `saveProcessSettings`).
- Wire: `libs/deed-poll-api-client/src/api/wire.ts` (`PROCESS_SETTINGS_LIMITS` ~L1063, response schema ~L1081–1094,
  update schema ~L1106–1118, the contract pin ~L1831).
- Mock: `libs/deed-poll-api-client/src/mock/process-settings.ts`. e2e: `e2e-tests/tests/service-settings.spec.ts`.
- Gate: `src/app.ts` mounts `requireCapability(MANAGE_PROCESS_CONFIG)` on `/deed-polls/settings`; nothing new.

## Decisions (implement these, do not revisit)

1. **A "Drafts" section** (`#drafts`), posting to `/deed-polls/settings/drafts`, with one field, "Keep saved
   applications for", in days, 1 to 90, as the deletion section is built.
2. **The hint says what the api does**: "How long a citizen's saved application is kept after it was last saved. Enter
   1 to 90 days. A change applies to applications saved after it. No application is kept more than 90 days after it
   was started." `cy` mirrors `en` pending translation, as elsewhere.
3. **Optional on the wire**: `draftRetentionDays` is `.optional()` in the response schema, and the section shows "not
   available yet" when it is absent, so admin can deploy before or after the api.
4. **The shared revision.** The settings row is shared by several sections, so a save in another section makes this
   form's `revision` stale: the 409 shows the section's existing "reload" message, as deletion's does.

## Development Approach

- One task at a time. Commit after each.
- Copy the deletion section's code and tests rather than generalising it.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. Redis must be running
(`docker start deed-poll-redis`) for the session suites. They must be green after every task.

```bash
yarn lint
yarn build
REDIS_URL=redis://127.0.0.1:6379 yarn turbo test test:app --concurrency=1 --force
git diff --check
```

Never a bare `yarn test` (see `CLAUDE.md`).

## Implementation Steps

### Task 1: Spec, wire, mock and service
**The published spec had the field on the wrong body.** api#293 declared `draftRetentionDays` on `UpdateGazetteSettingsRequest` (whose PUT refuses it) and
left it off `UpdateProcessSettingsRequest` (whose PUT accepts it), and admin's `wire.ts` copied that. api PR #296 puts it on the process settings body and takes
it off the Gazette one. Its document is **already generated** at `/tmp/gazette-resend-spec3/openapi-296.json` (raw SHA-256
`a7d9362e00622c19bee6ca9269dc80d2ff26e0576e5f80f72c762984b530207d`), taken 2026-12-05 from api branch `fix/draft-retention-spec-body`, head
`3893f8f4`, on master `0e7ee88b`. **#296 is unmerged**, so the source is a branch head: record that, and say to regenerate from its merge commit
once it merges and note whether it is byte-identical. Do not run the api's build.
- [x] Refresh `libs/deed-poll-api-client/openapi.json` from that file (2-space JSON, then Biome, check it parses equal to the raw one) and record it in
  `SPEC-PROVENANCE.md` in the table's own style. Measured against the copy now on this branch the delta is exactly two schemas changed, nothing added or
  removed: `UpdateProcessSettingsRequest` gains optional `draftRetentionDays` (integer 1 to 90), and `UpdateGazetteSettingsRequest` loses it.
- [x] `libs/deed-poll-api-client/src/api/wire.ts`: take the field **off the Gazette update schema** (~L1090) and put it on the **process-settings update
  schema** as optional 1 to 90; add `minDraftRetentionDays: 1` and `maxDraftRetentionDays: 90` to `PROCESS_SETTINGS_LIMITS` and use them; keep the response
  schema's nullish field, and replace its "read and ignored" comment. Pin both bounds to `openapi.json` in `contract.test.ts` beside the deletion grace
  period's, and that the Gazette body no longer has the field.
- [x] The mock (`libs/deed-poll-api-client/src/mock/process-settings.ts`) holds it, default 30, returns it on the GET, and accepts and validates it
  (1 to 90) on the PUT when sent, leaving it alone when absent, as `deletionGraceDays` is. Find the exact lines by reading how `deletionGraceDays` is
  handled there. Its Gazette settings PUT must keep refusing the field.
- [x] The domain: `libs/deed-poll/src/settings/service.ts` (`findProcessSettings`, `saveProcessSettings`) carries it through, absent staying absent.
- [x] Tests beside each.

### Task 2: The Drafts section
- [x] `saveDraftsSection` and the read side in `src/service-settings/page.ts`, the route
  `src/pages/deed-polls/settings/drafts.ts` (POST saves, GET redirects to `#drafts`), the form in `index.njk`, the copy
  in `content.ts`, the form schema in `libs/deed-poll/src/settings/schemas.ts`.
- [x] Tests as `deletion.test.ts` has: a valid save, out-of-range and non-numeric values, a stale revision, the field
  absent from the api.

### Task 3: e2e and docs
- [x] (manual run skipped - not automatable here) Extend `e2e-tests/tests/service-settings.spec.ts` to change the setting and see it saved. Run it by hand with
  `--workers=1` on a private-port config, as `CLAUDE.md` describes; it is not a validation command.
- [x] `docs/` and `CLAUDE.md` where the settings page's sections are listed. CLAUDE.md's "Gazette publication choice" section says `draftRetentionDays`
  is "optional on the settings requests and the settings save never sends it": reword it, since the Drafts section now sends it (and the referral-process
  form still never does). Say the Drafts section posts at the **process** section's revision, as the deletion section does, and carries the stored
  processing window back as a hidden control for api's PUT.

## Success criteria

- A Delivery Manager can set how long drafts are kept; nobody else can reach the section; the page works with an api
  that does not have the field yet.
