# Plan: the Delivery Manager's draft retention setting (phase 2b of 4)

## Overview

Citizens can now save a part-finished application and come back to it (phase 2). A draft is kept for a **Delivery
Manager setting, 30 days to start** (Steve, 2026-12-01), then deleted. deed-poll-api stores and enforces it
(deed-poll-api `docs/plans/20261202-citizen-2a-api-drafts.md`, decision 6): `draftRetentionDays`, 1 to 90, on
`GET`/`PUT /caseworker/process-settings`, optional on the PUT. This plan adds it to the settings page, as a "Drafts"
section beside "Application deletion".

**Deploy after deed-poll-api 2a.** Until then the field is absent from the api's response, and the section must say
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

### Task 1: Wire, mock and service
- [ ] `draftRetentionDays` in `PROCESS_SETTINGS_LIMITS` (1, 90), the response schema (optional) and the update schema
  (optional) in `libs/deed-poll-api-client/src/api/wire.ts`, with the contract pin updated.
- [ ] The mock (`libs/deed-poll-api-client/src/mock/process-settings.ts`) holds it, default 30.
- [ ] Tests beside each.

### Task 2: The Drafts section
- [ ] `saveDraftsSection` and the read side in `src/service-settings/page.ts`, the route
  `src/pages/deed-polls/settings/drafts.ts` (POST saves, GET redirects to `#drafts`), the form in `index.njk`, the copy
  in `content.ts`, the form schema in `libs/deed-poll/src/settings/schemas.ts`.
- [ ] Tests as `deletion.test.ts` has: a valid save, out-of-range and non-numeric values, a stale revision, the field
  absent from the api.

### Task 3: e2e and docs
- [ ] Extend `e2e-tests/tests/service-settings.spec.ts` to change the setting and see it saved. Run it by hand with
  `--workers=1` on a private-port config, as `CLAUDE.md` describes; it is not a validation command.
- [ ] `docs/` and `CLAUDE.md` where the settings page's sections are listed.

## Success criteria

- A Delivery Manager can set how long drafts are kept; nobody else can reach the section; the page works with an api
  that does not have the field yet.
