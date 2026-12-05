import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { z } from "zod";

const RESEND_JOURNEY_TTL_MS = 8 * 60 * 60_000;

const journeySchema = z
  .object({
    // Minted when the confirmation renders, never at the POST, so every retry of one confirmation carries one key.
    key: z.uuid(),
    batchId: z.string().min(1).max(255),
    recipientRevision: z.number().int().nonnegative(),
    recipientEmail: z.string().max(254),
    sentAt: z.string().max(40).nullable(),
    caseCount: z.number().int().nonnegative(),
    adultCount: z.number().int().nonnegative().nullable(),
    minorCount: z.number().int().nonnegative().nullable(),
    createdAt: z.number().int(),
    // Set once a send was attempted whose answer never came: from then on the page offers only the same request again.
    sealed: z.boolean()
  })
  .strict();

export function newGazetteResendJourney(input: Omit<GazetteResendJourney, "key" | "createdAt" | "sealed">): GazetteResendJourney {
  return { ...input, key: randomUUID(), createdAt: Date.now(), sealed: false };
}

/** Signed and bound to the session, so a tab or another user cannot substitute a key, a batch or a recipient revision. */
export async function sealGazetteResendJourney(req: Request, journey: GazetteResendJourney): Promise<string> {
  const payload = Buffer.from(JSON.stringify(journeySchema.parse(journey))).toString("base64url");
  return `${payload}.${await signature(req, payload)}`;
}

/** `null` for a missing, forged, other-session or other-batch token; `"expired"` once past its lifetime. */
export async function openGazetteResendJourney(req: Request, batchId: string): Promise<GazetteResendJourney | "expired" | null> {
  const token: unknown = req.body?.journey;
  if (typeof token !== "string" || token.length > 5_000) return null;
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra || !/^[a-f0-9]{64}$/.test(mac)) return null;
  const expected = await signature(req, payload);
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const result = journeySchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString()));
    if (!result.success || result.data.batchId !== batchId) return null;
    return Date.now() - result.data.createdAt > RESEND_JOURNEY_TTL_MS ? "expired" : result.data;
  } catch {
    return null;
  }
}

async function signature(req: Request, payload: string): Promise<string> {
  if (!req.sessionID) throw new Error("Gazette resend journey requires a session");
  // Lazy import: server.ts loads vault secrets before createApp imports config.
  const { default: config } = await import("config");
  return createHmac("sha256", config.get<string>("session.secret")).update(`gazette-resend-v1:${req.sessionID}:${payload}`).digest("hex");
}

export type GazetteResendJourney = z.infer<typeof journeySchema>;
