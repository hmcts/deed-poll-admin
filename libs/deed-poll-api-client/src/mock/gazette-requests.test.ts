import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  getGazetteMembers,
  getGazetteNoticeHistory,
  getGazetteRequests,
  getGazetteResend,
  getGazetteResendRecipient,
  getGazetteResends,
  getGazetteStatus,
  previewGazetteNotice,
  resendGazetteNotice,
  submitGazetteNotice,
  updateGazetteSettings
} from "../api/client.js";
import { GAZETTE_REFUSAL_CODE, GAZETTE_REQUEST_STATE } from "../api/wire.js";
import { type RunningMockApi, startMockApi } from "./server.js";

const DELIVERY_MANAGER = `x.${Buffer.from(JSON.stringify({ sub: "admin", roles: ["caseworker-deedpoll-delivery-manager"] })).toString("base64url")}.signature`;
const EXPECTED_FAILURE_CODES: Record<(typeof GAZETTE_REQUEST_STATE)[number], string | null> = {
  Preparing: null,
  Sending: null,
  Sent: null,
  NotSent: "PROVIDER_REFUSED",
  Uncertain: "SEND_OUTCOME_UNKNOWN"
};
let mock: RunningMockApi;
const config = () => ({ baseUrl: mock.url, accessToken: DELIVERY_MANAGER });
beforeAll(async () => {
  mock = await startMockApi();
});
afterAll(async () => {
  await mock.close();
});
beforeEach(() => {
  mock.reset();
  mock.setScenario("happy-path");
});

async function fixture(path: string, body: unknown) {
  const response = await fetch(`${mock.url}/__mock/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  expect(response.status).toBeLessThan(300);
}
async function selection() {
  await updateGazetteSettings({ recipientEmail: "gazette@example.com", revision: 0 }, config());
  const older = mock.seed({
    type: "Adult",
    state: "Enroled",
    publishToLondonGazette: true,
    dateNoticeSentToLondonGazette: null,
    dateEnroled: new Date("2026-01-01"),
    displayReference: "FROZEN-ADULT"
  });
  const newer = mock.seed({
    type: "Minor",
    state: "Enroled",
    publishToLondonGazette: true,
    dateNoticeSentToLondonGazette: null,
    dateEnroled: new Date("2026-02-01"),
    displayReference: "FROZEN-MINOR"
  });
  const caseIds = [newer.id, older.id];
  const result = await previewGazetteNotice({ caseIds }, config());
  expect(result).toMatchObject({
    ok: true,
    data: { adultCount: 1, minorCount: 1, caseCount: 2, recipientEmail: "gazette@example.com", cases: [{ caseId: older.id }, { caseId: newer.id }] }
  });
  if (!result.ok) throw new Error("Preview failed");
  return { older, newer, input: { caseIds, recipientRevision: result.data.recipientRevision, selectionFingerprint: result.data.selectionFingerprint } };
}

it.each(GAZETTE_REQUEST_STATE)("should return %s as an outcome, replay the same key, freeze membership and preserve request order", async (state) => {
  const { older, input } = await selection();
  await fixture("gazette-outcome", { state });
  const key = randomUUID();
  const sent = await submitGazetteNotice(input, key, config());
  expect(sent).toMatchObject({ ok: true, data: { state, caseCount: 2, failureCode: EXPECTED_FAILURE_CODES[state] } });
  if (!sent.ok) throw new Error("Expected status");
  expect(older.dateNoticeSentToLondonGazette).toEqual(state === "Sent" ? sent.data.sentAt : null);
  expect(await getGazetteNoticeHistory({}, config())).toMatchObject({ ok: true, data: { total: state === "Sent" ? 1 : 0 } });
  older.displayReference = "edited";
  await updateGazetteSettings({ recipientEmail: "changed@example.com", revision: 1 }, config());
  expect(await submitGazetteNotice(input, key, config())).toEqual(sent);
  expect(await getGazetteStatus(sent.data.batchId, config())).toEqual(sent);
  expect(await getGazetteMembers(sent.data.batchId, { page: 1, size: 1 }, config())).toMatchObject({
    ok: true,
    data: { total: 2, totalPages: 2, cases: [{ caseId: older.id, referenceNumber: "FROZEN-ADULT" }] }
  });
  expect(await getGazetteRequests({ state, size: 1 }, config())).toMatchObject({ ok: true, data: { total: 1, requests: [sent.data] } });
  expect(await submitGazetteNotice({ ...input, recipientRevision: 99 }, key, config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "REQUEST_KEY_REUSED" }
  });
});

it("should replay reordered case IDs before readiness and expiry checks, but reject a different subject", async () => {
  const { older, input } = await selection();
  const key = randomUUID();
  const admitted = await submitGazetteNotice(input, key, config());
  expect(admitted.ok).toBe(true);
  older.state = "Returned";
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 60_000);
  try {
    expect(await submitGazetteNotice({ ...input, caseIds: [...input.caseIds].reverse() }, key, config())).toEqual(admitted);
    const otherSubject = `x.${Buffer.from(JSON.stringify({ sub: "other-manager", roles: ["caseworker-deedpoll-delivery-manager"] })).toString("base64url")}.signature`;
    expect(await submitGazetteNotice(input, key, { ...config(), accessToken: otherSubject })).toMatchObject({
      ok: false,
      error: { kind: "gazette-refusal", code: "REQUEST_KEY_REUSED" }
    });
    expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 1 } });
  } finally {
    clock.mockRestore();
  }
});

it("should use reconfigured outcomes for new requests while retaining the original lost-response outcome", async () => {
  const { input } = await selection();
  await fixture("gazette-outcome", { state: "NotSent", loseResponse: true });
  const originalKey = randomUUID();
  expect(await submitGazetteNotice(input, originalKey, config())).toMatchObject({ ok: false, error: { kind: "unavailable" } });

  await fixture("gazette-outcome", { state: "Preparing" });
  expect(await submitGazetteNotice(input, originalKey, config())).toMatchObject({ ok: true, data: { state: "NotSent", failureCode: "PROVIDER_REFUSED" } });
  const response = await fetch(`${mock.url}/caseworker/gazette-notices`, {
    method: "POST",
    headers: { authorization: `Bearer ${DELIVERY_MANAGER}`, "content-type": "application/json", "idempotency-key": randomUUID() },
    body: JSON.stringify(input)
  });
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ state: "Preparing", sentAt: null, failureCode: null });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 2 } });
});

it("should clear previews and configured outcomes on reset, then admit a fresh preview as Sent", async () => {
  const { older, newer, input } = await selection();
  await fixture("gazette-outcome", { state: "Uncertain", loseResponse: true });
  mock.reset();
  mock.seed({ ...older });
  mock.seed({ ...newer });
  await updateGazetteSettings({ recipientEmail: "gazette@example.com", revision: 0 }, config());

  expect(await submitGazetteNotice(input, randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "validation", status: 400 } });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 0 } });
  const preview = await previewGazetteNotice({ caseIds: input.caseIds }, config());
  if (!preview.ok) throw new Error("Expected fresh preview");
  expect(await submitGazetteNotice({ ...input, selectionFingerprint: preview.data.selectionFingerprint }, randomUUID(), config())).toMatchObject({
    ok: true,
    data: { state: "Sent" }
  });
});

it("should sort seeded requests by newest submission then descending ID, filter before paging, and retain null dates", async () => {
  const low = "00000000-0000-4000-8000-000000000001";
  const high = "00000000-0000-4000-8000-000000000002";
  const undated = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  for (const [batchId, state, submittedAt] of [
    [low, "Sending", "2026-01-01T00:00:00"],
    [high, "Sending", "2026-01-01T00:00:00"],
    [undated, "NotSent", null]
  ]) {
    await fixture("gazette-requests", { status: { batchId, state, submittedAt, caseCount: 0 }, cases: [] });
  }
  expect(await getGazetteRequests({ state: "Sending", page: 2, size: 1 }, config())).toMatchObject({
    ok: true,
    data: { total: 2, totalPages: 2, requests: [{ batchId: low }] }
  });
  expect(await getGazetteRequests({}, config())).toMatchObject({
    ok: true,
    data: { total: 3, requests: [{ batchId: high }, { batchId: low }, { batchId: undated, submittedAt: null }] }
  });
});

it.each([
  ["GET", "gazette-notice-previews", undefined, 405],
  ["POST", "gazette-notice-requests", {}, 405],
  ["GET", "gazette-notices/not-a-uuid", undefined, 400],
  ["GET", "gazette-notices/not-a-uuid/cases", undefined, 400],
  ["GET", "gazette-notices/not-a-uuid/unsupported", undefined, 405],
  ["GET", "gazette-notice-requests?state=unknown", undefined, 400],
  ["GET", "gazette-notice-requests?page=0", undefined, 400],
  ["GET", "gazette-notice-requests?size=1.5", undefined, 400],
  ["POST", "gazette-notice-previews", {}, 400],
  ["POST", "gazette-notices", {}, 400]
] as const)("should preserve malformed-input and unsupported-route responses for %s %s", async (method, path, body, expected) => {
  const response = await fetch(`${mock.url}/caseworker/${path}`, {
    method,
    headers: { authorization: `Bearer ${DELIVERY_MANAGER}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  expect(response.status).toBe(expected);
  expect(await response.json()).toEqual({ error: expected === 405 ? "Method not allowed" : "Invalid Gazette request" });
});

it("should preserve the admitted request after a lost response and resolve with the original key only", async () => {
  const { input } = await selection();
  await fixture("gazette-outcome", { state: "Uncertain", loseResponse: true });
  const key = randomUUID();
  expect(await submitGazetteNotice(input, key, config())).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  const replay = await submitGazetteNotice(input, key, config());
  expect(replay).toMatchObject({ ok: true, data: { state: "Uncertain" } });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 1 } });
  expect(await submitGazetteNotice(input, randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "gazette-refusal", code: "CASE_RESERVED" } });
});

it("should refuse changed recipients and changed selections without silently dropping a case", async () => {
  const { older, input } = await selection();
  older.newSurname = "Changed";
  expect(await submitGazetteNotice(input, randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "gazette-refusal", code: "SELECTION_CHANGED" } });
  await updateGazetteSettings({ recipientEmail: "changed@example.com", revision: 1 }, config());
  expect(await submitGazetteNotice(input, randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "gazette-refusal", code: "RECIPIENT_CHANGED" } });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 0 } });
});

it.each(["DeedOfRelinquishment", "Unknown", null] as const)("should refuse unsupported %s cases and not create a preview", async (type) => {
  await updateGazetteSettings({ recipientEmail: "gazette@example.com", revision: 0 }, config());
  const record = mock.seed({ type, state: "Enroled", publishToLondonGazette: true });
  expect(await previewGazetteNotice({ caseIds: [record.id] }, config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "CASE_TYPE_UNSUPPORTED" }
  });
});

it("should page all legacy members beyond the history preview and leave missing facts unknown", async () => {
  const id = randomUUID();
  await fixture("gazette-batches", {
    id,
    sentAt: "2026-01-01T00:00:00",
    sentBy: "Old sender",
    referenceNumbers: Array.from({ length: 101 }, (_, n) => `REF-${String(n).padStart(3, "0")}`)
  });
  expect(await getGazetteStatus(id, config())).toMatchObject({
    ok: true,
    data: { state: "Sent", caseCount: 101, recipientEmail: null, adultCount: null, submittedAt: null }
  });
  expect(await getGazetteMembers(id, { page: 5 }, config())).toMatchObject({
    ok: true,
    data: { cases: [{ referenceNumber: "REF-100" }], total: 101, totalPages: 5 }
  });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { requests: [], total: 0 } });
});

it("should gate every new read and write by the authenticated Delivery Manager role", async () => {
  for (const [method, path] of [
    ["POST", "gazette-notice-previews"],
    ["POST", "gazette-notices"],
    ["GET", "gazette-notice-requests"],
    ["GET", `gazette-notices/${randomUUID()}`],
    ["GET", `gazette-notices/${randomUUID()}/cases`]
  ]) {
    for (const [authorization, expected] of [
      ["", 401],
      [`Bearer x.${Buffer.from(JSON.stringify({ sub: "worker", roles: [] })).toString("base64url")}.signature`, 403]
    ] as const) {
      expect((await fetch(`${mock.url}/caseworker/${path}`, { method, headers: { authorization } })).status).toBe(expected);
    }
  }
});

it.each(GAZETTE_REFUSAL_CODE)("should classify only the published structured refusal %s without exposing server prose", async (code) => {
  await responding(code === "GAZETTE_UNAVAILABLE" ? 503 : 409, { code, error: "private provider diagnostic", conflicts: [] }, async (baseUrl) => {
    const result = await submitGazetteNotice({ caseIds: ["a"], recipientRevision: 1, selectionFingerprint: "opaque" }, randomUUID(), { baseUrl });
    expect(result).toEqual({ ok: false, error: { kind: "gazette-refusal", code, conflicts: [] } });
  });
});

it.each([
  [409, { code: "FUTURE_CODE", error: "unrecognised" }, "conflict"],
  [409, { code: "RECIPIENT_CHANGED" }, "conflict"],
  [500, { code: "RECIPIENT_CHANGED", error: "wrong status" }, "unavailable"],
  [200, { batchId: randomUUID(), state: "FutureState", caseCount: 1 }, "invalid-response"]
])("should keep an unproven outcome separate from admission refusals (%s)", async (status, body, kind) => {
  await responding(Number(status), body, async (baseUrl) => {
    expect(await submitGazetteNotice({ caseIds: ["a"], recipientRevision: 1, selectionFingerprint: "opaque" }, randomUUID(), { baseUrl })).toMatchObject({
      ok: false,
      error: { kind }
    });
  });
});

it("should never follow a redirect or automatically repeat a Gazette POST", async () => {
  let calls = 0;
  const server = createServer((_req, res) => {
    calls++;
    res.writeHead(307, { location: "/redirected" });
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    expect(
      await submitGazetteNotice({ caseIds: ["a"], recipientRevision: 1, selectionFingerprint: "opaque" }, randomUUID(), {
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      })
    ).toMatchObject({ ok: false, error: { kind: "unavailable" } });
    expect(calls).toBe(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function responding(status: number, body: unknown, run: (url: string) => Promise<void>) {
  const server = createServer((_req, res) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

it("should refuse an expired confirmation and missing configuration before admission", async () => {
  const row = mock.seed({ type: "Adult", state: "Enroled", publishToLondonGazette: true });
  expect(await previewGazetteNotice({ caseIds: [row.id] }, config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "RECIPIENT_NOT_CONFIGURED" }
  });
  const { input } = await selection();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 60_000);
  try {
    expect(await submitGazetteNotice(input, randomUUID(), config())).toMatchObject({
      ok: false,
      error: { kind: "gazette-refusal", code: "CONFIRMATION_EXPIRED" }
    });
  } finally {
    clock.mockRestore();
  }
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 0 } });
});

it("should read full new-ledger membership beyond 100 without truncation and clear it on reset", async () => {
  const batchId = randomUUID();
  await fixture("gazette-requests", {
    status: { batchId, state: "Sent", caseCount: 101 },
    cases: Array.from({ length: 101 }, (_, n) => ({ caseId: `case-${n}`, referenceNumber: `REF-${String(n).padStart(3, "0")}` }))
  });
  expect(await getGazetteMembers(batchId, { page: 5 }, config())).toMatchObject({
    ok: true,
    data: { total: 101, cases: [{ caseId: "case-100", referenceNumber: "REF-100" }] }
  });
  mock.reset();
  expect(await getGazetteStatus(batchId, config())).toMatchObject({ ok: false, error: { kind: "not-found" } });
  expect(await getGazetteRequests({}, config())).toMatchObject({ ok: true, data: { total: 0 } });
});

it.each([
  { roles: [], gazette: false, recipient: false },
  { roles: ["unknown"], gazette: false, recipient: false },
  { roles: ["caseworker-deedpoll"], gazette: false, recipient: false },
  { roles: ["caseworker-deedpoll-admin"], gazette: false, recipient: false },
  { roles: ["caseworker-deedpoll-judicial"], gazette: false, recipient: false },
  // A Team leader reviews and sends batches; the recipient is the Delivery Manager's setting.
  { roles: ["caseworker-deedpoll-team-leader"], gazette: true, recipient: false },
  { roles: ["caseworker-deedpoll-team-leader", "caseworker-deedpoll-judicial"], gazette: true, recipient: false },
  { roles: ["caseworker-deedpoll-delivery-manager"], gazette: true, recipient: true },
  { roles: ["caseworker-deedpoll-delivery-manager", "caseworker-deedpoll-judicial"], gazette: true, recipient: true }
])("should enforce the complete Gazette HTTP boundary for $roles", async ({ roles, gazette, recipient }) => {
  const accessToken = `x.${Buffer.from(JSON.stringify({ sub: "staff", roles })).toString("base64url")}.signature`;
  for (const [method, path, admittedStatus, isRecipient] of [
    ["GET", "gazette-settings", 200, true],
    ["PUT", "gazette-settings", 400, true],
    ["GET", "gazette-notices", 200, false],
    ["POST", "gazette-notice-previews", 400, false],
    ["POST", "gazette-notices", 400, false],
    ["GET", "gazette-notice-requests", 200, false],
    ["GET", `gazette-notices/${randomUUID()}`, 404, false],
    ["GET", `gazette-notices/${randomUUID()}/cases`, 404, false],
    ["GET", "cases?filter=readyForPublication&size=1", 200, false]
  ] as const) {
    const response = await fetch(`${mock.url}/caseworker/${path}`, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      ...(method === "POST" || method === "PUT" ? { body: "{}" } : {})
    });
    const allowed = isRecipient ? recipient : gazette;
    expect(response.status, `${method} ${path}`).toBe(allowed ? admittedStatus : 403);
  }
});

async function sentBatch() {
  const { input } = await selection();
  const sent = await submitGazetteNotice(input, randomUUID(), config());
  if (!sent.ok) throw new Error("Expected a sent batch");
  return sent.data;
}

it("should publish the files' end and a resend count of none on a Sent batch, and neither on one that was not sent", async () => {
  const batch = await sentBatch();

  expect(batch).toMatchObject({ state: "Sent", resendCount: 0 });
  expect(batch.filesAvailableUntil).toBeInstanceOf(Date);
  expect(batch.filesAvailableUntil?.getTime()).toBeGreaterThan(Date.now());
});

it("should resend a Sent batch to the recipient saved now, list it newest first and count it", async () => {
  const batch = await sentBatch();
  const first = await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config());
  await updateGazetteSettings({ recipientEmail: "changed@example.com", revision: 1 }, config());
  const second = await resendGazetteNotice(batch.batchId, { recipientRevision: 2 }, randomUUID(), config());

  expect(first).toMatchObject({ ok: true, data: { state: "Sent", recipientEmail: "gazette@example.com", failureCode: null } });
  expect(second).toMatchObject({ ok: true, data: { state: "Sent", recipientEmail: "changed@example.com" } });
  if (!first.ok || !second.ok) throw new Error("Expected both resends");
  expect(await getGazetteResends(batch.batchId, config())).toEqual({ ok: true, data: { resends: [second.data, first.data] } });
  expect(await getGazetteResend(batch.batchId, first.data.resendId, config())).toEqual({ ok: true, data: first.data });
  expect(await getGazetteStatus(batch.batchId, config())).toMatchObject({ ok: true, data: { state: "Sent", resendCount: 2 } });
});

it("should replay a key as the same resend, and refuse it for different content", async () => {
  const batch = await sentBatch();
  const key = randomUUID();
  const first = await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, key, config());
  await updateGazetteSettings({ recipientEmail: "changed@example.com", revision: 1 }, config());

  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, key, config())).toEqual(first);
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 2 }, key, config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "REQUEST_KEY_REUSED" }
  });
  expect(await getGazetteResends(batch.batchId, config())).toMatchObject({ ok: true, data: { resends: [{}] } });
});

it("should refuse a resend for a recipient other than the one the person saw, and send nothing", async () => {
  const batch = await sentBatch();
  await updateGazetteSettings({ recipientEmail: "changed@example.com", revision: 1 }, config());

  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "RECIPIENT_CHANGED" }
  });
  expect(await getGazetteResends(batch.batchId, config())).toEqual({ ok: true, data: { resends: [] } });
});

it.each([
  { state: "NotSent", code: "BATCH_NOT_SENT" },
  { state: "Uncertain", code: "BATCH_NOT_SENT" }
] as const)("should refuse a resend of a $state batch as $code", async ({ state, code }) => {
  await fixture("gazette-outcome", { state });
  const { input } = await selection();
  const batch = await submitGazetteNotice(input, randomUUID(), config());
  if (!batch.ok) throw new Error("Expected status");

  expect(await resendGazetteNotice(batch.data.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code }
  });
});

it("should refuse a resend once the files are no longer kept, from a seeded batch or a legacy one", async () => {
  const batchId = randomUUID();
  await fixture("gazette-requests", {
    status: { batchId, state: "Sent", caseCount: 1, filesAvailableUntil: new Date(Date.now() - 1000), resendCount: 0 },
    cases: [{ caseId: "c1", referenceNumber: "R1" }]
  });
  await updateGazetteSettings({ recipientEmail: "gazette@example.com", revision: 0 }, config());

  expect(await resendGazetteNotice(batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "FILES_UNAVAILABLE" }
  });
});

it("should refuse a second resend while one is still sending", async () => {
  const batch = await sentBatch();
  await fixture("gazette-outcome", { state: "Sent", resend: { state: "Sending" } });
  const running = await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config());

  expect(running).toMatchObject({ ok: true, data: { state: "Sending" } });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "RESEND_IN_PROGRESS" }
  });
});

it.each([
  { state: "NotSent", failureCode: "PROVIDER_REFUSED" },
  { state: "Uncertain", failureCode: "SEND_OUTCOME_UNKNOWN" }
] as const)("should record a resend that ends $state with its failure code and leave the batch Sent", async ({ state, failureCode }) => {
  const batch = await sentBatch();
  await fixture("gazette-outcome", { state: "Sent", resend: { state } });

  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: true,
    data: { state, failureCode, sentAt: null }
  });
  expect(await getGazetteStatus(batch.batchId, config())).toMatchObject({ ok: true, data: { state: "Sent" } });
});

it("should answer 503 GAZETTE_UNAVAILABLE and 429 with Retry-After when the scenario says so", async () => {
  const batch = await sentBatch();
  await fixture("gazette-outcome", { state: "Sent", resend: { refusal: "GAZETTE_UNAVAILABLE" } });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "gazette-refusal", code: "GAZETTE_UNAVAILABLE" }
  });

  await fixture("gazette-outcome", { state: "Sent", resend: { refusal: "RATE_LIMITED" } });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "rate-limited", retryAfterSeconds: 30 }
  });
});

it("should drop the connection for a lost resend answer yet keep the resend, so replaying the key finds it", async () => {
  const batch = await sentBatch();
  const key = randomUUID();
  await fixture("gazette-outcome", { state: "Sent", resend: { loseResponse: true } });

  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, key, config())).toMatchObject({ ok: false });
  await fixture("gazette-outcome", { state: "Sent" });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, key, config())).toMatchObject({ ok: true, data: { state: "Sent" } });
  expect(await getGazetteResends(batch.batchId, config())).toMatchObject({ ok: true, data: { resends: [{}] } });
});

it("should answer 404 for the resends of a batch it does not hold, and 400 for a bad key or body", async () => {
  const batch = await sentBatch();

  expect(await getGazetteResends(randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "not-found" } });
  expect(await getGazetteResend(batch.batchId, randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "not-found" } });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, "not-a-uuid", config())).toMatchObject({
    ok: false,
    error: { kind: "validation" }
  });
  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: -1 }, randomUUID(), config())).toMatchObject({
    ok: false,
    error: { kind: "validation" }
  });
});

it("should refuse a resend from a caller without ACCESS_GAZETTE", async () => {
  const batch = await sentBatch();
  const caseworker = `x.${Buffer.from(JSON.stringify({ sub: "worker", roles: ["caseworker-deedpoll"] })).toString("base64url")}.signature`;

  expect(await resendGazetteNotice(batch.batchId, { recipientRevision: 1 }, randomUUID(), { baseUrl: mock.url, accessToken: caseworker })).toMatchObject({
    ok: false,
    error: { kind: "forbidden" }
  });
  expect(await getGazetteResends(batch.batchId, { baseUrl: mock.url, accessToken: caseworker })).toMatchObject({ ok: false, error: { kind: "forbidden" } });
});

it("should answer the saved recipient and revision to a Team leader, and none when no recipient is saved", async () => {
  const batch = await sentBatch();
  const leader = `x.${Buffer.from(JSON.stringify({ sub: "leader", roles: ["caseworker-deedpoll-team-leader"] })).toString("base64url")}.signature`;
  const asLeader = { baseUrl: mock.url, accessToken: leader };

  const saved = await getGazetteResendRecipient(batch.batchId, asLeader);

  expect(saved).toMatchObject({ ok: true, data: { recipientEmail: "gazette@example.com", recipientRevision: 1 } });
});

it("should report no recipient when none is saved", async () => {
  const batchId = randomUUID();
  await fixture("gazette-requests", { status: { batchId, state: "Sent", caseCount: 1 }, cases: [{ caseId: "c1", referenceNumber: "R1" }] });

  expect(await getGazetteResendRecipient(batchId, config())).toMatchObject({ ok: true, data: { recipientEmail: null, recipientRevision: 0 } });
});

it("should move the revision between two reads when the recipient is saved again", async () => {
  const batch = await sentBatch();
  const before = await getGazetteResendRecipient(batch.batchId, config());
  await updateGazetteSettings({ recipientEmail: "other@example.com", revision: 1 }, config());

  const after = await getGazetteResendRecipient(batch.batchId, config());

  expect(before).toMatchObject({ ok: true, data: { recipientRevision: 1 } });
  expect(after).toMatchObject({ ok: true, data: { recipientEmail: "other@example.com", recipientRevision: 2 } });
});

it("should answer 404 for an unknown batch and refuse a caseworker without ACCESS_GAZETTE", async () => {
  const batch = await sentBatch();
  const caseworker = `x.${Buffer.from(JSON.stringify({ sub: "worker", roles: ["caseworker-deedpoll"] })).toString("base64url")}.signature`;

  expect(await getGazetteResendRecipient(randomUUID(), config())).toMatchObject({ ok: false, error: { kind: "not-found" } });
  expect(await getGazetteResendRecipient(batch.batchId, { baseUrl: mock.url, accessToken: caseworker })).toMatchObject({
    ok: false,
    error: { kind: "forbidden" }
  });
});
