# Deployment Guide

This guide covers deployment procedures for the application, including both preview and production environments.

## Overview

The application is deployed to Azure Kubernetes Service (AKS) using Helm charts, driven by the **Jenkins CNP
pipeline** (`Jenkinsfile_CNP`). The deployment strategy differs between environments:

| Environment | Trigger | Cluster | Purpose |
|-------------|---------|---------|---------|
| Preview | Pull Request | `cft-preview-01-aks` | Isolated testing per PR |
| AAT / Production | Merge to `master` | `cft-aat-00-aks` / prod | Live application |

This repo owns **no Terraform**. The resource group, Key Vault, App Insights and Redis all live in
[`hmcts/deed-poll-infra`](https://github.com/hmcts/deed-poll-infra), and that root must have applied at least
once before anything here can deploy — nothing enforces that ordering mechanically. See
[`PIPELINES.md`](PIPELINES.md) for the pipeline itself and for the work still outstanding before a deploy can
go green.

It also owns **no database**. The Postgres that shared root provisions is `deed-poll-api`'s; this app holds no
connection string, runs no migration and serves no page without api. See
[deed-poll-api](#deed-poll-api) below for what that adds to a deploy.

## Prerequisites

### Access Requirements

- **Azure Portal**: Access to HMCTS Azure subscription
- **AKS Cluster**: kubectl credentials for target cluster
- **Container Registry**: Push access to `hmctsprod.azurecr.io`
- **Jenkins**: the pipeline authenticates as its own managed identity — no repository secrets are involved

### Tools Required

```bash
# Install required tools
brew install azure-cli kubernetes-cli helm

# Azure login
az login

# Get AKS credentials (preview example)
az aks get-credentials \
  --resource-group cft-preview-01-rg \
  --name cft-preview-01-aks \
  --admin
```

## Helm Chart Architecture

### One chart, one component

```
charts/deed-poll-admin/
├── Chart.yaml                    # The nodejs base chart, plus redis for preview only
├── values.yaml                   # The real configuration — required by helmInstall
├── values.aat.template.yaml      # AAT overrides (envsubst'd, then appended)
├── values.preview.template.yaml  # Preview overrides, one per pull request
└── .helmignore
```

Three things about that layout are load-bearing rather than tidy, and `src/deployment-chart.test.ts` pins
each of them — every one otherwise fails only on a real Jenkins run:

- **The directory is `charts/`, not `helm/`.** `Helm.HELM_RESOURCES_DIR` in `hmcts/cnp-jenkins-library` is the
  literal `charts`, and `helmInstall` throws `No Helm charts directory found at charts` before doing anything
  else. It then requires `charts/${product}-${component}/values.yaml`.
- **There is no bare `values.template.yaml`, and adding one would delete configuration.** `helmInstall` does
  `envsubst < values.template.yaml > values.yaml` — it renders that name *over* `values.yaml` rather than
  layering on top of it, so anything `values.yaml` holds that the template does not restate is silently lost:
  the vault list, `aadIdentityName`, `applicationPort`, both probe paths, every `IDAM_*` variable. A
  `values.${environment}.template.yaml` is *appended* to helm's `-f` list instead, which is what an override
  file has to do. `pcs-frontend` and `deed-poll-web` both have only that form.
- **`global.environment` is deliberately not set in any values file.** `helmInstall` passes it with `--set`,
  which beats any `-f`, and the templates are only run through `envsubst` — which expands `$VAR` and
  `${VAR}` and nothing else, so a `${VAR:-default}` would reach Helm as that literal string.

### Dependencies

| Dependency | Source | Purpose |
|------------|--------|---------|
| `nodejs` | `oci://hmctsprod.azurecr.io/helm` | The HMCTS base chart. What makes this a CNP chart |
| `redis` | `charts.bitnami.com/bitnami` | **Preview only** — `redis.enabled` is `false` everywhere else |

**No `file://` dependency and no condition gating a component of this repo's own.** The umbrella chart at
`helm/deed-poll-admin/` and its four `deed-poll-admin-{web,api,crons,postgres}` subcharts are gone:
`api` and `postgres` went with the data access layer, `crons` was a component holding one `console.log` that
was never written, and `web` is inlined here — because `az acr build … .` builds a single root `Dockerfile`
into a single `deed-poll/admin` image and `helmInstall` exposes exactly that one image as `${IMAGE_NAME}`.
An umbrella chart needs one `${*_IMAGE}` per subchart and nothing sets those. The `postgresql` subchart went
too: this app has no database, so a per-PR one has nothing to put in it. Restoring any of them starts in
`hmcts/deed-poll-api`, not here.

`redis` is the one surviving subchart and the one surviving `*.enabled` condition, and it switches an
upstream chart rather than one of ours — see [Preview Environment](#preview-environment).

## Environment Configuration

### Preview Environment

Preview environments are automatically created for each pull request:

**Naming Convention:**
- Release: `{product}-{component}-pr-{PR#}` — `deed-poll-admin-pr-123`, which is `helmInstall`'s
  `"${product}-${component}-${imageTag}"`
- Namespace: `{team}` (e.g., `deed-poll`)
- Host: `${SERVICE_FQDN}`, which the pipeline computes from `azPrivateDns.getHostName(aksServiceName)` and
  exports to the values templates. **The chart does not build a hostname out of parts**, and must not: the
  `${TEAM_NAME}` and `${ENVIRONMENT}` this used to interpolate are not exported to a template at all, and
  `TEAM_NAME` is a team *display* name looked up in `cnp-jenkins-config/team-config.yml`, not a slug

**Automatic Cleanup:**
- Environments are deleted when PRs are closed, by the platform's preview pipeline
- The `ns:`, `prd:` and `rel:` PR labels went with `.github/workflows/` — `job.pr-comment.yml` was the only
  thing that applied them and `job.helm-cleanup.yml` the only thing that read them. Nothing does either now

**An ephemeral session store per PR, which is a decision and not a default.** `deed-poll-infra` applies on
the `aat`, `demo`, `ithc`, `perftest` and `prod` branches and never in `preview`, so there is no `redis-url`
in a preview vault — and `assertRedisUrl` refuses `config/default.json`'s loopback default outside
development, so a preview pod would fail fast rather than come up sessionless. `values.preview.template.yaml`
therefore enables the `redis` subchart, standalone with no auth and no persistence, sets `REDIS_URL` to
`{{ .Release.Name }}-redis-master`, and **re-declares the vault list without `redis-url`** — which is what
makes the override take effect at all: `getPropertiesVolumeSecrets` writes every mounted secret to
`process.env` under its alias unconditionally on the mount-point path, so a mounted `redis-url` would
overwrite it and point the PR at AAT's cache.

Pointing preview at AAT's cache was the alternative, and was rejected: every open PR would share one
keyspace, so a collision or a flush in one is felt in the rest, and preview sessions would outlive the PR
inside a store nothing here can clear. Was gap 4 in [`PIPELINES.md`](PIPELINES.md); resolved 2026-09-10.

The subchart's probe budget is raised to 10s (HDPI-8155). Under Dynatrace node instrumentation the
chart-default 2s exec-probe budget leaves redis permanently Running-but-not-Ready, and a never-Ready master
is excluded from its Service endpoints. This app does not crashloop on that the way `deed-poll-web` does —
`getRedisClient` races `connect()` against `REDIS_CONNECT_TIMEOUT_MS` and serves anyway — but `redisStatus`
then reports `redis: DOWN` for ever, so the web pod is never added to its own Service either and the PR
environment answers nothing. Same cause, same fix, different symptom.

**And no database, by design.** The per-PR Postgres went with the data access layer. A preview points
`DEED_POLL_API_URL` at AAT's api instead, which means **preview writes land in AAT's data** — acceptable
while there is no live data, and stated at the value itself so it is not discovered later.

### Production Environment

Production configuration should include:

**Key Differences from Preview:**
- Its own `deed-poll-api`, not AAT's
- Proper resource limits and requests
- Horizontal pod autoscaling
- Production-grade secrets management

**Example Production Values** — note the shape: `nodejs:` at the top level, not nested under a `web:`
subchart key, because there is no subchart. Production redirect URIs are also **deliberately empty** in the
IDAM registration and must be added before any production deploy; nothing enforces that, and there is no
production hostname yet.

```yaml
# values.prod.template.yaml — appended after values.yaml, like the aat one
nodejs:
  replicas: 3
  resources:
    requests:
      cpu: 500m
      memory: 512Mi
    limits:
      cpu: 1000m
      memory: 1Gi
```

**Do not add `PERSONA_SWITCHER_ENABLED` to a production template.** `src/deployment-chart.test.ts` fails on
any `values.*.template.yaml` that sets it `"true"` for an environment the runtime allowlist does not name, so
a production template carrying it reds the build rather than shipping. See the next section for why.

### The abuse-limit mode

`RATE_LIMIT_MODE` is set to `observe` in `charts/deed-poll-admin/values.yaml` (`src/rate-limit/`, OWASP plan 06).
Roll out in `observe`, compare the `rate_limit …` log lines with api's, then move to `enforce` together with api;
`off` is the rollback. `Chart.yaml` was bumped to 0.0.4 with the value because Flux reconciles on chart version.
See `docs/plans/completed/20261016-abuse-limits-admin.md`.

### Checking the abuse limits in observe

This is OWASP plan 06, Task 6. Run it in AAT after either app's limits or mode change. It proves that both apps
count a real subject and log what `enforce` would refuse, while refusing nothing.

**Use email preview, not search.** Every case-list read in AAT also runs the CCD linking sweep, so a search
loop would link records into CCD. A preview only renders the email. Nothing is sent, stored or created. The
budget is 30 previews per 10 minutes per subject, in both apps.

1. **Do one real preview.** Sign in to AAT admin as a caseworker. On a test case, open an email, fill it in, and
   choose to preview it.
2. **Copy that request.** In the browser's developer tools, open Network, find the `POST …/emails/<template>/preview`
   request, and choose **Copy as cURL (bash)**. Save it to a file outside the repository. **It contains your
   session cookie**: don't commit or share it, and delete it afterwards.
3. **Run the check:** `scripts/rate-limit-observe-check.sh <that file>`.
   - It refuses anything but a preview POST to AAT's admin. `scripts/rate-limit-observe-check-parse.py` parses the
     copied command into an argument list and accepts only what a browser writes: one destination URL, other URLs
     only in a `Referer` or `Origin` header, no `Host` or forwarding header, no line break or other control
     character in a header or cookie, a form body, no method but `POST`, no
     config, output or upload option, no file read with `@`, and no unquoted shell syntax. The script then runs exactly that list, with `--disable` first so `~/.curlrc`
     cannot change it, and never `eval`s the file (review finding R16; plan
     `docs/plans/completed/20261022-r11-r16-path-segments-and-observe-guard.md`). A refusal names no value from the
     file. `--check-only` parses and stops, sending nothing.
   - It needs `python3` on the `PATH`. Without it the script stops with exit 3 before sending anything.
   - It waits for a fresh 10-minute window if the current one is nearly over.
   - It sends 35 previews a second apart and prints a count of each response status.
   - Expect all `200`. A `429` means something is enforcing.
4. **Query App Insights** (`deed-poll-aat`), with the start and end times the script printed:

   ```kusto
   traces
   | where timestamp between (datetime(<start>) .. (datetime(<end>) + 2m))
   | where message startswith "rate_limit bucket=email-preview"
   | parse message with "rate_limit bucket=" bucket " mode=" mode " subject=" subject " count=" count:long " limit=" limit:long
   | summarize lines = count(), modes = make_set(mode), maxCount = max(count) by cloud_RoleName
   ```

   Expect two rows, `deed-poll-admin-web` and `deed-poll-api`. Each should have `lines` of 5 (the requests over
   30), `modes` of `["observe"]` only, and `maxCount` of 35. Previews you did by hand in the same window count
   too, so add one to each for every one of those. The two apps should always agree. Then check that nothing was refused:
   `requests | where timestamp between (datetime(<start>) .. datetime(<end>)) | where resultCode == "429" | count`
   should be 0.

What a failed check means:
- **No api rows, but admin rows present:** the previews didn't reach api. The copied form failed validation,
  which admin counts before validating; check the page shows the email.
- **No rows at all:** check the time range and that sampling is 100% (`itemCount == 1`).
- **A `mode=enforce` line:** check `RATE_LIMIT_MODE` in the chart and in Flux.

### The persona switcher's two environment variables

The persona switcher (`src/auth/persona-switcher.ts`) signs a tester in as another persona's real IDAM user,
which makes it a **privilege-escalation mechanism by design**: anyone who can reach it holds every persona it
offers. `NODE_ENV` cannot gate it — `package.json`'s `start` is `NODE_ENV=production node dist/server.js`, so
every deployed pod including AAT's and preview's runs as production — so the decision comes from the chart,
per environment, through two conditions that must both hold.

| Variable | Where it is set | Notes |
|---|---|---|
| `PERSONA_SWITCHER_ENABLED` | `"false"` in `charts/deed-poll-admin/values.yaml`, `"true"` in `values.aat.template.yaml` only. Preview deliberately inherits `"false"`, because it deploys with `global.environment=aat` and runs every PR's unreviewed code (OWASP M1) | Mapped with `__format: "json"` so it arrives as a boolean and is compared `=== true`. Without that, config hands back the *string* `"false"` — which is truthy, i.e. a value meaning "off" that reads as "on". A production deploy inherits `values.yaml` plus no template, so it gets `false`. `config/production.json` restates the `false` but **cannot enforce** it: node-config applies `custom-environment-variables.json` after `{NODE_ENV}.json`, so the variable always wins |
| `ENVIRONMENT_NAME` | `charts/deed-poll-admin/values.yaml`, as `{{ .Values.global.environment }}` | Checked against `PERSONA_SWITCHER_ENVIRONMENTS` (`development`, `test`, `aat`), so a `demo` or `prod` deploy that somehow carried the flag still gets no switcher. **`config/default.json` leaves it empty on purpose**: an unset variable must match nothing, or a deploy path that does not render it (a Flux `HelmRelease`, a hand-rolled ConfigMap, a `--set` that dropped the key) collapses two independent conditions into one. `yarn dev` and `vitest.config.ts` are the two places that name their own environment, since neither has a chart |
| `PERSONA_SWITCHER_EMAIL_DOMAIN` | Unset; defaults to `example.com` | Only the AAT path uses it, where persona users are **created on demand** through `idam-testing-support-api` (AAT's test users are swept after ~3h, so a fixed account in a values file would work until the first cleanup). A values-file override exists because no request from the devcontainer reaches AAT's IDAM, so which domains it accepts is unverified |
| `PERSONA_SWITCHER_PASSWORD` | Unset; defaults to the local fixture password | Used **only** in the seeded environments (`development`, `test`), where it has to match `scripts/seed-idam-users.mjs` — pinned by a test in `src/auth/persona-switcher.test.ts`. A created AAT user's password is generated in-process and never written down, so the AAT path adds no secret to the vault |

**AAT needs an IDAM registration change before the switcher can work there** — `password` and
`client_credentials` grant types — and until it lands every persona refuses with a reason naming that PR
rather than reaching the 500 page. See [`PIPELINES.md`](PIPELINES.md).

### The IDAM user dashboard link

The service settings page's "Staff and access" section links to the IDAM user dashboard through
`IDAM_USER_DASHBOARD_URL` (`externalLinks.idamUserDashboard`; it linked to XUI's staff administration until
2026-12-01). It is a link, never a permission: IDAM checks its own access.

| Variable | Where it is set | Notes |
|---|---|---|
| `IDAM_USER_DASHBOARD_URL` | `charts/deed-poll-admin/values.yaml`: `https://idam-user-dashboard.platform.hmcts.net` when `global.environment` is `prod`, otherwise `https://idam-user-dashboard.{env}.platform.hmcts.net`. `values.preview.template.yaml` pins AAT's. `config/default.json` holds AAT's for local runs | A non-production environment must never name the production dashboard. `src/deployment-chart.test.ts` renders every environment through `helm template` to prove it, but **those render tests skip without `helm`**, and nobody has confirmed the Jenkins agents have it |

## deed-poll-api

**This app serves no case page without api**, and api is a separate deployable in
[`hmcts/deed-poll-api`](https://github.com/hmcts/deed-poll-api). There are no migrations here to run and no
database to connect to: that is api's, along with the schema and the Flyway migrations that maintain it.

### What a deploy of this app needs from api

| Item | State |
|---|---|
| **api deployed to the target environment** | **Outstanding.** api's own `docs/plans/jenkins-pipeline-cutover.md` is what makes this true; until it lands, a deployed pod's readiness probe reports DOWN and Kubernetes keeps it out of the Service. That is the intended behaviour — a pod that cannot reach api cannot serve a single case page |
| **Process settings** (`GET`/`PUT /caseworker/process-settings`, api PR #135 `539da63`, and `MANAGE_PROCESS_CONFIG` in `/me`) | Must be serving on **every** api replica before this app's settings page is deployed. Until then a `/me` answer without `MANAGE_PROCESS_CONFIG` means the whole `/deed-polls/settings` area answers 403 on the 404 view, and that includes the London Gazette recipient editor and the old `/deed-polls/gazette/settings` address, which redirects into it; if the capability arrives but the settings endpoints do not, the page's reads fail and its sections show their unavailable sentences. Nobody edits process settings while old api pods remain. After the deploy, an existing Delivery Manager session gets the "Service settings" link within one token lifetime, or at once on signing in again |
| **Masters, bank holidays and the extended process settings** (`/caseworker/masters`, `/caseworker/process-settings/bank-holidays` and the seven-field `PUT /caseworker/process-settings`, api D1 `504ce4b` on `feat/d-referral-assignment`, unmerged) | Must be serving on **every** api replica before this version. On an older api the Masters and bank holiday sections show their unavailable sentences, and a referral-process save is refused: every save sends seven fields, and the processing window's minimum is now 1,440 minutes |
| **Referral assignment** (`PUT /caseworker/cases/{id}/referrals/{referralId}/assignment` and the Masters list; api D2 `41b238d` on `feat/d-referral-assignment`, unmerged) | Superseded by the referral queue below, which builds on it: this version offers Masters no pool and no claim, so against an api older than D2 an `Open` referral has no way to reach a judge |
| **Referral queue** (`GET /caseworker/referral-queue`, `POST /caseworker/referral-queue/sends`, the assignment `PUT` restricted to `ALLOCATE_REFERRALS` and `Claimed`, no `masterId` on `POST …/referrals`, `windowCap` in the process settings, and `ALLOCATE_REFERRALS` in `/me`; api F1 `cc1deef` on `feat/f-referral-queue`, unmerged) | Must be serving on **every** api replica before this version, with no expand-then-contract step. Against D2 the Referrals screen's reads fail, every raised referral stays `Open` with nothing in this app able to send it, and a referral-process save is refused because it sends `windowCap`. Until `/me` carries `ALLOCATE_REFERRALS` the whole `/deed-polls/referrals` area answers 403 on the 404 view and the case list shows no Referrals link; an existing Team leader or Delivery Manager session gets it within one token lifetime, or at once on signing in again |
| **Management information** (`GET /caseworker/management-information/{volume,stage-durations,referral-outcomes,completion}` and `VIEW_MANAGEMENT_INFORMATION` in `/me`; api #165/#166, master `e7ee862`) | Must be serving on **every** api replica before this version. Until `/me` carries `VIEW_MANAGEMENT_INFORMATION` the whole `/deed-polls/management-information` area, its CSVs included, answers 403 on the 404 view and the case list shows no link; if the capability arrives but the endpoints do not, each KPI section shows its unavailable sentence and each CSV is the error page. An existing Team leader or Delivery Manager session gets the link within one token lifetime, or at once on signing in again |
| **Application deletion** (`POST /caseworker/cases/{id}/deletion-requests`, `GET /caseworker/application-deletions/{requestId}`, its `restore`, `lastChangedOn` on the case detail, `deletionGraceDays` in the process settings, and `DELETE_APPLICATION` in `/me`; api#175 `576d559`, spec from master `e6a84c3`) | Must be serving on **every** api replica before this version. See [Application deletion](#application-deletion) for the release note |
| **Document deletion** (`POST /caseworker/cases/{id}/documents/{documentId}/deletion-requests`, `GET /caseworker/cases/{id}/document-deletions/{requestId}`, `documentVersion` on each case-detail document, and `DOCUMENT_DELETION_UNRESOLVED` on application deletion; api#179 `d632cdc`) | Must be serving on **every** api replica before this version. See [Document deletion](#document-deletion) |
| **Draft retention** (`draftRetentionDays` on `GET`/`PUT /caseworker/process-settings`; api 2a and api#296) | Must be serving on **every** api replica (api#296 included, not only #293) before this version. While api omits the field the Drafts tab says the setting is not available yet, but an api that returns it without accepting it on the process `PUT` would refuse a save |
| **Citizen fee and read-only Fee reference** (`feeAmountPence` on `GET`/`PUT /caseworker/process-settings`, api#303 merged `1628be37`; `readOnlyFields` on the case detail, api#304) | Should be serving on **every** api replica before this version, but admin tolerates both being absent. Without #303 the Citizen fee tab says the setting is not available yet; with it, an unset fee draws the "No fee is set" warning, and no citizen can pay until a Delivery Manager sets one. Without #304 every Fee reference stays editable, as before. Setting the fee is what turns citizen payment on |
| **Citizen court consideration** (`citizenConsiderations` and `citizenConsiderationDetails`, both in `readOnlyFields` on the case detail; `CITIZEN_EVIDENCE_UNRESOLVED` on application deletion's 409; api#319 with #315) | Deploy on **every** api replica first, then web#150, then this version. Without #319 both fields are absent and no request-to-the-court panel is drawn; without #315 the new deletion refusal code never arrives. No rollout step beyond the order |
| **Rejected direction asks no Gazette question** (`changesToStandardPublication` optional and nullable on `JudicialDirectionRequest`; api#290, head `16860f2`, unmerged) | Must be serving on **every** api replica before this version. Against an older api, a rejection sent with no Gazette answer is refused with a 400 naming `changesToStandardPublication`, a field the form does not draw for a rejection, so a Master cannot reject |
| **Gazette direction tag** (`publicationChangesDirected` on `CaseSummaryResponse`; api#291, unmerged) | Must be serving on **every** api replica before this version. Against an older api the field is absent, so the Gazette ready and selection lists draw no "Master directed changes" tag even for directed cases, which reads as "no directed changes". The per-case review's warning is unaffected |
| **Gazette publication choice** (`gazettePublication`, `gazetteDetails` and `gazetteWithheld` on the case responses and `gazettePublication` on the summary; api#294, merged `31ec96b`) | Must be serving on **every** api replica before this version. Against an older api the three case-detail fields are absent and strict, so case pages fail the contract check and show "could not be loaded", and the Enrolment form's `gazettePublication`/`gazetteDetails` are not accepted. The spec refresh also carried api#292 and #293, which admin does not call |
| **Gazette resend** (`GET`/`POST /caseworker/gazette-notices/{batchId}/resends`, `GET …/resend-recipient`, `filesAvailableUntil` and `resendCount` on the batch status; api PR #292 `082629e3` and #295) | Must be serving on **every** api replica before this version. Against an older api a Sent batch's status carries no `filesAvailableUntil`, so the request page says the spreadsheets are no longer kept and offers no resend; the resend routes are never reached |
| `DEED_POLL_API_URL` | Set in `charts/deed-poll-admin/values.yaml` to `http://deed-poll-api-{env}.service.core-compute-{env}.internal` — the CNP internal host of api's `charts/deed-poll-api`, cluster-internal and cleartext, not an ingress. Preview overrides it to AAT's, because api's preview deploys are per-PR hosts with no stable name |
| `DEED_POLL_API_TIMEOUT_MS` | Optional, and when set it overrides every call's timeout except the Gazette submit, its status-check replay and the document preview, which it can only shorten. Unset, each call keeps its own: 10 s for JSON calls, 60 s for uploads (`UPLOAD_TIMEOUT_MS`), 27 s for a document preview (`PREVIEW_TIMEOUT_MS`, above api's 25 s conversion budget and inside the gateways' 30 s), and for the Gazette submit what is left of a 25 s budget from the request's arrival, capped at 20 s (`GAZETTE_SUBMIT_TIMEOUT_MS`, findings R03 and R03b). A value below 20 s turns a slow but successful Gazette send back into an unknown outcome; a value above 20 s does not lengthen it. An unparseable value falls back to those per-call defaults rather than becoming `NaN`. The readiness probe does **not** use it: `HEALTH_PROBE_TIMEOUT_MS` is fixed at 2s, because a probe must answer on its own terms |
| **An S2S credential** | **Nothing to add, and adding one would be wrong.** api authenticates a *forwarded IDAM access token* and nothing else — see its `SecurityConfiguration`, an OAuth2 resource server with no `ServiceAuthorization` filter, and `openapi.json`, whose only security scheme is `bearerAuth`. The caseworker's own token, held in this app's session, is the whole credential. If api ever adds S2S, the answer is a token provider minting one per call against `service-auth-provider-api`, plus an S2S microservice name registered for **this app**; it is not a static secret in the vault. `deed-poll-web/docs/external-dependencies.md` tracks the same requirement for the other frontend |

### Application deletion

**Release note.** This version lets a Delivery Manager permanently delete an application created in error or
duplicated, restore it during a grace period, and set that period on the settings page's Application deletion tab
(plan `docs/plans/20261118-dm-application-deletion.md`; "Application deletion" in `CLAUDE.md`).

- **Deploy order.** api#175 (merged as `576d559`; this app's `openapi.json` is from master `e6a84c3`, which adds only
  api tests, see `libs/deed-poll-api-client/SPEC-PROVENANCE.md`) on **every** api replica first, with
  `DELETE_APPLICATION` granted to Delivery Managers alone and api's migration seeding `deletionGraceDays` (14). Against
  an older api the capability never arrives, so no link and no page is offered; a mixed rollout where `/me` grants it
  but a replica lacks the endpoints shows the confirmation's or status page's unavailable state, and nothing is deleted.
- **Admin may ship before api's clean-up is switched on** (Steve, 2026-11-25). With `APPLICATION_DELETION_WORKER_ENABLED`
  and Retain and Dispose off, a deleted application is hidden at once and restorable for its grace period; after it, the
  request stays `Pending` and the status page says the application will be permanently removed, naming no date. Permanent
  removal starts only when api switches the worker on, a later, separate activation with its own rehearsal and evidence
  (api `docs/APPLICATION-DELETION.md`, "Rollout order"). Do not tell the business deletion is permanent in practice until
  that activation has been rehearsed on disposable fixtures and evidenced.
- **Existing sessions.** A Delivery Manager gets the **Delete application** link within one token lifetime of api
  granting the capability, or at once on signing in again.
- **Nothing to configure here**: no new environment variable, secret or chart value. The audit (who, the reason and the
  note) is api's; this app adds no log or event for it.
- **Not part of this release's evidence.** The browser journeys (`yarn test:application-deletion`) run against the
  mock, which removes nothing remotely. No live deletion was made in any environment while building it.

### Document deletion

**Release note.** This version lets every member of staff (caseworkers, Team leaders and Delivery Managers; never a
Master) permanently delete one supporting document from the application's Documents tab. They must give a reason,
which api records in its audit trail and in a case note it writes itself. A document in use is refused with "This
document is currently being used and cannot be deleted. Try again once the operation has finished." There is no
Restore, and a copy already downloaded or emailed cannot be recalled (plan
`docs/plans/20261125-permanent-document-deletion.md`; "Document deletion" in `CLAUDE.md`).

- **Deploy order.** api#179 (merged `d632cdc`; this app's `openapi.json` is from it, see
  `libs/deed-poll-api-client/SPEC-PROVENANCE.md`) on **every** api replica first. The Delete link needs no capability, so
  unlike application deletion nothing in `/me` holds it back: against an older api the case detail has no
  `documentVersion` and the adapter refuses it, so the case page fails. **Do not deploy this app before api.**
- **api's prerequisites, from api `docs/DOCUMENT-DELETION.md` ("Activation blockers", "Runbook"):**
  - The recovery sweep, `DOCUMENT_DELETION_RECOVERY_ENABLED`, is on by default and independent of
    `APPLICATION_DELETION_WORKER_ENABLED`. Off, a 202 request stays `InProgress` and is never reported `Completed`, so
    confirm it is on in each environment.
  - Under CDAM (prod), `deed_poll_api` needs `UPDATE` on `DEEDPOLL` in the **deployed** CDAM's `service_config.json`.
    Without it every CDAM deletion becomes `NeedsAttention` `CDAM_PERMISSION` *after* the document has been fenced.
    Check the deployed CDAM image before exposing this app in prod.
  - There is no supported way to settle a `NeedsAttention` request yet. It stays visibly unresolved, the document stays
    fenced and the application cannot be deleted (`DOCUMENT_DELETION_UNRESOLVED`). Watch
    `deedpoll.documents.deletion.requests{status}`.
- **Rehearsal checklist** (api `docs/DOCUMENT-DELETION-SMOKE.md`; disposable fixtures only, never a real application):
  - [ ] AAT (filesystem store): a disposable application with two documents. Delete one from this app with a reason.
    Expect the "Document deleted" banner, the other document still listed, api's case note naming the document and
    reason, both audit events, and the file absent from `DOCUMENT_STORE_ROOT`.
  - [ ] AAT: during queued work on a document, confirm the in-use sentence, then a deliberate resubmit once it settles.
  - [ ] AAT: a replayed submission (the same confirmation sent twice) creates one request, one note and one audit.
  - [ ] Prod (CDAM), after the CDAM permission check: a Delivery Manager creates a disposable test application,
    uploads a test document, deletes it with a reason, and confirms the note, the audit and CDAM's 404 for the
    document. Then they delete the application through application deletion. AAT cannot prove the CDAM path.
  - [ ] Record the request ids and outcomes (never the reason) in the release ticket.
- **Existing sessions.** Nothing to wait for: the link is drawn for every staff session at once.
- **Nothing to configure here**: no new environment variable, secret or chart value. This app writes no note, audit
  or log of the reason.
- **Not part of this release's evidence.** The browser journeys (`yarn test:document-deletion`) run against the mock,
  which removes nothing remotely. No live deletion or deployment was made while building it, and none of the
  rehearsal above has been run.

### Document previews

The document viewer (see the README) renders the PDF that api's
`GET /caseworker/cases/{id}/documents/{documentId}/preview` and
`GET /judicial/referrals/{referralId}/documents/{documentId}/preview` return. **Both are outstanding:** they are api
PR #129 (`19bb0c2`, unmerged when this app's viewer was built), and the adapter's spec copy is taken from that PR.
Deploy that api change before this one, or every preview fails and only **Download original** works.

- **DOCX needs api's Docmosis Tornado converter**, provisioned through the infrastructure repositories with its
  credentials held by api. This app holds no converter credential and needs no new secret. Until the converter is
  there, api answers a DOCX preview with 503 `PREVIEW_UNAVAILABLE`, and the viewer shows its fixed
  preview-unavailable sentence with the original still downloadable. PDF, JPEG, PNG and TIFF previews can be
  released before it (decision 3 of the plan).
- **Timeout.** A preview waits up to 27 s (`PREVIEW_TIMEOUT_MS` in the api client), just above api's 25 s budget and
  inside both Application Gateways' 30 s `request_timeout`. `DEED_POLL_API_TIMEOUT_MS` can only shorten it.
- **Assets.** The PDF.js worker, fonts, cmaps and image decoders are built into `dist/assets/` and served from the
  pod. Nothing is fetched from a CDN, and the CSP needs no new host, no `unsafe-eval` and no `wasm-unsafe-eval`.
  The worker is PDF.js's unminified (patched) legacy build, about 514 KB gzipped, because the minified one is unpatched.
- **AAT acceptance is still to do and cannot come from the mock:** synthetic documents of every type, including a
  multi-page TIFF and a court-generated DOCX, checked for pagination and fonts, original downloads checked for
  equality, staff and judicial refusals checked, and converter outage checked. See the plan's Post-Completion.

### Gazette send timeout follow-up

**Outstanding, for others.** api sends a Gazette batch inside the submit request and waits up to 60 s on Notify,
but both Application Gateways on the path default `request_timeout` to 30 s and neither entry overrides it: the
backend gateway (deed-poll-api's entry in `azure-platform-terraform`'s `backend_lb_config.yaml`) and the frontend
gateway in front of this app (`terraform-module-applicationgateway`'s default). This app therefore gives the submit
at most 20 s, and only what is left of a 25 s budget counted from the request's arrival, so that it answers the
browser inside 30 s whatever the review re-check and a token refresh spent first. That bounds the send only: the
re-check's case reads and the refresh keep their own timeouts, so if they alone outlast 30 s (a very slow api) the
caseworker still gets the gateway's error page, with nothing sent. `DEED_POLL_API_TIMEOUT_MS` can only
shorten the send's wait. Under a 5 s floor nothing is sent: the page says so and keeps the same request key, so sending or
checking again is the same keyed request. A send that times out shows as an unknown outcome; Check request status
recovers it and nothing is sent twice. The fix is a platform change
raising `request_timeout` on both gateways for deed-poll, or api sending asynchronously. Once both are raised, raise
`GAZETTE_SUBMIT_TIMEOUT_MS` in the api client and `SEND_BUDGET_MS` in `src/gazette/send-deadline.ts` to sit well
inside the new frontend limit. See `docs/plans/completed/20261021-r03-gazette-submit-timeout.md` and
`docs/plans/completed/20261021-r03b-gazette-send-deadline.md`.

### API URL validation and transport follow-up

Startup validates `DEED_POLL_API_URL` before connecting to Redis or serving requests. It must be an
absolute HTTP(S) URL without credentials, query or fragment. A failure names the setting without
logging its value. Direct adapter callers receive the same validation. Every API redirect is refused,
so a proxy redirect cannot forward a token or request body to a different destination.

The existing private HTTP endpoint remains supported. This does **not** establish encrypted transport.
Fortify finding `3B96C2B66F875E1E836CEAB415F8EA96` remains open pending Platform Ops confirmation of the
actual route and network controls, or provision of a working TLS route. AAT's private hostname presented
a mismatched `*.aat.platform.hmcts.net` certificate on 19 October 2026, and the API Service targets HTTP
port 4550. The companion API OpenAPI change (#117) uses a relative `/` server and changes no runtime transport.
HTTPS enforcement is deferred; verify the certificate, Node trust and each backend hop before changing
the runtime URL. These checks cover the
shared deed-poll API client; they are not a policy for separate IDAM/test-user HTTP clients.

### There is no rollback of data from here

An api change that needs reverting is reverted in api. This app holds no schema, so a rollback here is a
Helm rollback of a stateless pod — see [Rollback Procedures](#rollback-procedures).

## Session lifetime

A signed-in session has two limits, enforced by `src/auth/session-lifetime.ts` from timestamps held in Redis.
The cookie expiry and any client-side warning are conveniences; neither decides anything.

| Variable | Chart value | Meaning |
|---|---|---|
| `SESSION_IDLE_TIMEOUT_SECONDS` | `1800` (30 min) | Ends a session with no activity for this long |
| `SESSION_ABSOLUTE_TIMEOUT_SECONDS` | `36000` (10 h) | Ends a session this long after sign-in, however active. A token refresh never extends it |
| `SESSION_TIMEOUT_LOGOUT_PATH_REGISTERED` | `"false"` | `"true"` once IDAM has `/session-timed-out` registered as a post-logout address for this client |

- **The values are recommended defaults, not a decision.** The service owner sets the policy; a decision changes only
  the chart. `assertSessionTimeouts` refuses to start unless `300 <= idle < absolute <= 86400`.
- **A timeout ends the session here and at IDAM**, as logout does. A GET returns, after IDAM end-session, to
  `/session-timed-out` (or `/` until the address is registered), and "Sign in again" resumes the original page. A
  timed-out POST gets a 401 page saying the changes were not saved; nothing is replayed.
- **During an IDAM discovery outage a timeout or logout ends the session here only** (R04). The 5 s discovery
  cooldown included, a timed-out GET goes straight to `/session-timed-out`, a timed-out POST's 401 page links to
  `/login`, and logout still clears the cache and redirects to `/signed-out`, a public page whose "Sign in again" is
  only a link. Never `/`, which would start IDAM sign-in at once. The same page is used when IDAM advertises no
  end-session endpoint. The IDAM session is not ended, so once IDAM recovers "Sign in again" may sign the person at the
  PC straight back in. Each such ending logs `IDAM end-session
  address unavailable; the session was ended locally only`.
- **Activity** is any signed-in request to a non-public page, recorded at most once a minute. Public pages, health
  probes and assets do not count.
- **Redis TTL** is derived from the session: a signed-in key lives until 15 minutes after its absolute deadline, any
  other key 10 minutes. The cookie `maxAge` is the absolute limit.
- **First deploy signs everyone out once.** Sessions created before the limits carry no timestamps and are ended.
- **Rollback:** raise `SESSION_IDLE_TIMEOUT_SECONDS` in the chart, or revert the release. Older code ignores the new
  session fields.

### Session writes and rollout

Since the E01 fix (`docs/plans/completed/20261020-e01-session-revocation.md`) the session store is `GuardedSessionStore`, which
refuses any write that could recreate a logged-out or expired session or overwrite a newer one, and coordinates token
refreshes across pods with a lease. The contract is in `CLAUDE.md` under "Session writes". What it means for a deploy:

- **The keyspace changed, from `admin-sess:` to `admin-sess-v2:`.** Nothing is migrated: the first deploy signs every
  caseworker and judge out once. Old string records are never read by the new store and expire on their own TTL, at
  most the absolute limit plus 15 minutes after their last write. Do not delete them by hand — the Redis is shared with
  `deed-poll-web`, and a pattern delete there is a production change in its own right.
- **Mixed versions are safe in one direction only.** An old pod reads and writes only `admin-sess:`, so it cannot read,
  rewrite or resurrect a guarded record, and a new pod never reads an old one. Being balanced between versions mid-rollout
  signs a user out, never in. Old pods still have the E01 defect for their own old-keyspace sessions, so the guarantee
  holds only once no old pod is serving.
- **Procedure.** Deploy with the ordinary rolling update; announce the one-off sign-out beforehand. Confirm the rollout
  has finished and no pod of the previous ReplicaSet remains (`kubectl get pods -n {namespace}`, every
  `deed-poll-admin` pod on the new image). Only then treat E01 as closed in that environment. No session invalidation step is
  needed or wanted; the old keys age out.
- **Rollback** to an image before the fix returns everyone to `admin-sess:` (another sign-in) and to the old defect.
  The `admin-sess-v2:` keys are ignored and expire on their TTL. Rolling forward again signs everyone out once more.
- **Failure modes are closed.** A Redis error or timeout (2 s per command) fails the request; a refused write after
  logout or expiry signs the request out with a redirect to `/login`; a refresh that lost its lease fails rather than
  asking IDAM again, and the next refresh with a rotated-away token signs the user out. None of this logs a session id,
  subject or token.
- **What it does not do.** It guarantees this app's stored session. It does not revoke the IDAM tokens a session held;
  that remains IDAM's end-session on logout, when IDAM is reachable, and api's token validation.

## Security events

Sign-ins, sign-outs, persona switches and refusals go to App Insights as `customEvents`, through
`securityEvent` in `src/auth/security-events.ts`. The vocabulary and property rules are in `CLAUDE.md`. Without an App
Insights client (local and test runs) each event is one JSON `console.info` line instead.

To check them in AAT, run this in the App Insights resource's Logs:

```kusto
customEvents
| where timestamp > ago(1d)
| where name startswith "auth." or name in ("authz.denied", "csrf.refused")
| extend subject = tostring(customDimensions.subject),
         sid = tostring(customDimensions.sid),
         reason = tostring(customDimensions.reason),
         route = tostring(customDimensions.route)
| project timestamp, name, subject, sid, reason, route
| order by timestamp desc
```

Expect **no** `route` containing `?` and **no** `subject` containing `@`. Either is a leak of a query string or an
email address, and is a defect to fix, not a value to filter out. Add
`| where route contains "?" or subject contains "@"` to the query above: it should return no rows.

A `POST` from a signed-in session carrying no `Sec-Fetch-Site` and no named `Origin` (a hand-run `curl` or script
with a copied cookie) is refused 403 and recorded as `csrf.refused` with `fetchSite: "absent"`; such events are
expected from non-browser clients, not a fault.

Alert rules over these events are not in this repo; they belong to a later `deed-poll-infra` change.

### Security headers and sign-out

Every response carries a deny-all `Permissions-Policy` and no `X-Frame-Options` (framing is governed by the CSP's
`frame-ancestors 'self'`). Sign-out is `POST /logout`, and the CSP's `form-action` is `'self'` plus the origin of
`IDAM_ISSUER_URL`, because the browser applies `form-action` to the POST's redirect to IDAM's end-session page. That
assumes IDAM's discovered `end_session_endpoint` (and any hop it redirects through before the
`post_logout_redirect_uri`) is on the issuer's origin; if it is not, the browser blocks the redirect after the local
session has ended and the user is left signed in at IDAM. After a deploy, check `curl -I` on a page for the two
headers, and sign out from the header in a browser to confirm it reaches IDAM's end-session page with no CSP error in
the console.

## Secrets Management

### Azure Key Vault Integration

Secrets are injected from the `deed-poll-{env}` Key Vault, which is created by
[`hmcts/deed-poll-infra`](https://github.com/hmcts/deed-poll-infra), not by anything in this repo. The chart
mounts them as a properties volume; the Jenkins pipeline does not inject them.

```yaml
# In Helm values
keyVaults:
  deed-poll:
    secrets:
      - name: app-insights-connection-string
        alias: APPLICATION_INSIGHTS_CONNECTION_STRING
      - name: redis-url
        alias: REDIS_URL
```

### Required Secrets

Names are **per component** where sharing would be unsafe — `deed-poll-web` reads the same vault, and one
session signing key across a caseworker service and a public one would make a forged cookie portable between
them.

| Secret | Alias | Description |
|--------|-------|-------------|
| `app-insights-connection-string` | `APPLICATION_INSIGHTS_CONNECTION_STRING` | Application Insights telemetry. Shared — `deed-poll-api` is Spring Boot and reads the same entry |
| `redis-url` | `REDIS_URL` | Session store. One instance per environment shared with `deed-poll-web`, so this app prefixes its keys `admin-sess-v2:` (formerly `admin-sess:`, see [Session writes and rollout](#session-writes-and-rollout)) rather than the library default `sess:`. Written as `rediss://` against the TLS port, and `assertRedisUrl` refuses to start on a cleartext or loopback URL outside development |
| `admin-session-secret` | `SESSION_SECRET` | Session cookie signing key |
| `admin-idam-client-secret` | `IDAM_CLIENT_SECRET` | IDAM OIDC client secret. **Does not exist yet** — it comes from IDAM by hand once the client registration lands |

The chart fails to start a pod when a named secret is absent from the vault, so the last two entries are the
ones to check first when a deploy will not come up. **`postgres-url` is deliberately not in that list**: this
app holds no database credential since the api cutover, and `apps/crons` — which never held one either —
no longer exists.

### When the secrets are read, and why the order matters

`loadSecrets()` — `src/secrets.ts` — reads the mounted volume into `process.env`, and
`server.ts` awaits it **before** importing `./app.js`, dynamically:

```ts
await loadSecrets();
const { createApp } = await import("./app.js");
```

That ordering is load-bearing rather than tidy. `config` resolves `custom-environment-variables.json` once,
when it is first loaded, and caches the result — it is not a lazy read on `.get()`. ESM evaluates everything
an entrypoint statically imports before the entrypoint runs a line, so loading the secrets from inside
`createApp` was too late: `config` had already resolved every value from the placeholders in
`config/default.json`, and a pod read `redis://localhost:6379` and the checked-in session secret however
correct its vault was. `libs/deed-poll` avoids the same trap differently — `deed-poll-api.ts` reads
`process.env.DEED_POLL_API_URL` lazily, per call, rather than resolving a base URL at module scope, so it is
correct at any point in the startup sequence.

The symptom is misleading, which is what makes it worth knowing: `assertRedisUrl` crashloops the pod with an
error blaming a missing `redis-url` entry that is present. A static
`import { createApp } from "./app.js"` in `server.ts` reintroduces it, and `src/server.test.ts`
exists to fail when one does.

### Adding New Secrets

1. Add the secret to the vault in `hmcts/deed-poll-infra` — not by hand in the portal
2. Update `charts/deed-poll-admin/values.yaml`'s `keyVaults:` block to reference it — **and
   `values.preview.template.yaml`'s, which re-declares the whole list because Helm replaces a list rather
   than merging it.** `src/secrets.ts` reads the first of those out of the image to build the alias map, and
   `src/deployment-chart.test.ts` asserts the two lists stay in step
3. Update the application to read the aliased environment variable
4. Read it through `config` (add it to `config/default.json` and `custom-environment-variables.json`) or
   straight from `process.env` — either works, because `loadSecrets()` has already run. Do **not** add a
   second `getPropertiesVolumeSecrets` call inside `createApp`

## Health Checks

**Do not point liveness at `/health`.** `healthcheck()` serves `/health`, `/health/readiness` and
`/readiness` from `readinessChecks`, and only `/health/liveness` and `/liveness` from `checks` — see
`libs/cloud-native-platform/src/healthcheck/healthcheck-middleware.ts`. `src/app.ts` deliberately leaves
`checks` **empty** and puts Redis and `deed-poll-api` on readiness alone, so that a dependency outage
takes pods out of service instead of restarting them: restarting cannot fix someone else's Redis, and a
rolling restart turns a recoverable outage into a self-inflicted one. A liveness probe on `/health` would
run the readiness checks and undo all of that.

### Liveness Probe

Whether the process is answering at all. Deliberately has no checks behind it:

```yaml
livenessProbe:
  httpGet:
    path: /health/liveness
    port: 3000
  initialDelaySeconds: 30
  periodSeconds: 10
```

### Readiness Probe

Whether the application can serve traffic — Redis reachable, and `deed-poll-api` answering:

```yaml
readinessProbe:
  httpGet:
    path: /health/readiness
    port: 3000
  initialDelaySeconds: 5
  periodSeconds: 5
```

The Redis entry checks `isReady` and bounds the `PING` (`redisStatus` in `src/app.ts`) rather than
awaiting a bare ping. `runChecks` awaits every check with a bare `Promise.all`, so a check that does not
settle hangs the endpoint for the whole outage and reports neither Redis nor api. Kubernetes would
still take the pod out of service on the probe's own timeout, so the cost is an endpoint that tells whoever is
diagnosing the outage nothing.

The api entry is `deedPollApiStatus()` in `libs/deed-poll/src/api/deed-poll-api.ts`, and it is what replaced
the Postgres table check when the data access layer went. It hits api's unauthenticated `/health` with its own
fixed 2s timeout — deliberately not `DEED_POLL_API_TIMEOUT_MS`, for the `Promise.all` reason above — and logs
the classification (`unavailable` vs `timeout`) before collapsing to UP/DOWN, because being paged for
"readiness DOWN" with no further detail wastes most of the diagnosis. It proves reachability only: the sole
token this app holds is a caseworker's, in a session, and no session exists at probe time.

### What a Redis outage looks like

The client is created with `disableOfflineQueue: true`. Without it, node-redis *buffers* commands issued while
the client is reconnecting — `isOpen` true, `isReady` false — and the promise never settles: since
`express-session` reads the store on every request and `requireAuth` is global, an outage would present as
browsers hanging with no error page and no log line, and with an unbounded backlog of queued commands, because
the empty liveness checks mean nothing restarts the pod either. With it, a store operation during an outage
rejects immediately and the request gets the starter's 500 page.

The trade is deliberate: a sub-second reconnect (an Azure Cache failover, a patching window) now 500s the
requests in flight rather than making them wait it out. Readiness already takes the pod out of the Service for
anything longer, and a bounded error beats an unbounded wait. `src/session-store.test.ts` pins it
against a closed port, so a regression fails the suite rather than waiting for an outage to reveal itself.

## Troubleshooting

### Common Issues

#### Pods Not Starting

```bash
# Check pod status
kubectl get pods -n {namespace}

# View pod details
kubectl describe pod {pod-name} -n {namespace}

# Check logs
kubectl logs {pod-name} -n {namespace}
```

**Common Causes:**
- Image pull errors (check registry credentials)
- Resource limits exceeded (OOMKilled)
- Health check failures
- Missing secrets or configmaps

#### Helm Release Stuck

Nothing recovers this automatically any more — the lock handling and retry logic lived in
`deploy-preview.sh`, which went with `.github/workflows/`. `helmInstall` fails the build instead, so recover
by hand:

```bash
# Check release status
helm status {release-name} -n {namespace}

# View history
helm history {release-name} -n {namespace}

# Rollback to previous version
helm rollback {release-name} {revision} -n {namespace}

# Force uninstall (last resort)
helm uninstall {release-name} -n {namespace} --no-hooks
```

#### Readiness DOWN, or every case page 500s

Almost always api. The pod logs one line per failed probe naming the classification:

```bash
# What the probe itself says
kubectl exec -it {app-pod} -n {namespace} -- \
  /bin/sh -c 'wget -qO- http://localhost:3000/health/readiness'

# Whether api is reachable from this pod at the URL this pod is using
kubectl exec -it {app-pod} -n {namespace} -- \
  /bin/sh -c 'echo $DEED_POLL_API_URL && wget -qO- $DEED_POLL_API_URL/health'

# The classification, logged by deedPollApiStatus
kubectl logs {app-pod} -n {namespace} | grep 'deed-poll-api readiness'
```

`unavailable` is api down or the URL wrong; `timeout` is api too slow, which waiting may fix. A 401 from a
case page rather than the probe is the other shape: the probe is unauthenticated, so it stays UP while every
caseworker's token is being rejected.

### Manual Deployment

If automated deployment fails:

```bash
# 1. Build the image. One image and one Dockerfile, at the repo root — the same one
#    `az acr build … .` builds.
docker build -t hmctsprod.azurecr.io/deed-poll/admin:manual .

# 2. Push to registry
docker push hmctsprod.azurecr.io/deed-poll/admin:manual

# 3. Render the environment override the way the pipeline does. Only IMAGE_NAME and
#    SERVICE_FQDN are substituted; do not set TEAM_NAME or ENVIRONMENT, neither of which
#    helmInstall exports and neither of which the chart uses.
cd charts/deed-poll-admin
helm dependency update
IMAGE_NAME=hmctsprod.azurecr.io/deed-poll/admin:manual \
SERVICE_FQDN=deed-poll-admin-staging.aat.platform.hmcts.net \
  envsubst < values.aat.template.yaml > values.aat.yaml

# 4. Deploy. values.yaml first, then the override on top — the order is the point, and
#    global.environment comes from --set because that is what the pipeline does.
helm upgrade --install {release-name} . \
  --namespace {namespace} \
  --values values.yaml \
  --values values.aat.yaml \
  --set global.environment=aat \
  --wait \
  --timeout 10m
```

## Monitoring

### Application Insights

Azure Application Insights provides:
- Request/response metrics
- Error tracking and alerting
- Performance monitoring
- Distributed tracing

### Kubernetes Monitoring

```bash
# Real-time pod metrics
kubectl top pods -n {namespace}

# Event log
kubectl get events -n {namespace} --sort-by='.lastTimestamp'

# Resource usage
kubectl describe resourcequota -n {namespace}
```

### Inspecting case data

Not from here. There is no database and no Studio: the data is api's, so inspection is api's tooling against
api's database. This was `https://{team}-{release}-postgres.preview.platform.hmcts.net`, an unauthenticated
read/write browser over applicant PII behind an ingress host, and it is not something to rebuild.

## Rollback Procedures

### Helm Rollback

```bash
# List revisions
helm history {release-name} -n {namespace}

# Rollback to specific revision
helm rollback {release-name} {revision} -n {namespace}

# Verify rollback
kubectl get pods -n {namespace}
```

### Image Rollback

If a specific image version needs to be reverted:

```bash
# Update image tag
helm upgrade {release-name} . \
  --namespace {namespace} \
  --set nodejs.image=hmctsprod.azurecr.io/deed-poll/admin:previous-tag \
  --reuse-values
```

## References

- **Pipelines**: [`PIPELINES.md`](PIPELINES.md) — the Jenkins CNP pipeline, and what is still outstanding
- **Architecture**: [`ARCHITECTURE.md`](ARCHITECTURE.md) — system architecture
- **Shared infrastructure**: [`hmcts/deed-poll-infra`](https://github.com/hmcts/deed-poll-infra) — the vault,
  Redis and App Insights this chart depends on
- **The service holding the data**: [`hmcts/deed-poll-api`](https://github.com/hmcts/deed-poll-api), and
  [`docs/plans/completed/02-dal-cutover-to-api.md`](plans/completed/02-dal-cutover-to-api.md) for why it
  holds it
- **Why it is split this way**:
  [`.business_context/DEED_POLL_INFRA_PLAN.md`](../.business_context/DEED_POLL_INFRA_PLAN.md)
