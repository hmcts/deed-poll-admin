/**
 * What the applicant asked the court to consider online (api#319; plan `docs/plans/completed/20261218-citizen-court-consideration.md`),
 * as the case page and the raise-a-referral page draw it.
 *
 * **Flag only** (Steve, 2026-12-17): api raises no referral, and this decides nothing. It exists so the request cannot be
 * missed. A null list means the applicant was never asked and an empty one that they asked for nothing, and neither has
 * anything to show.
 */
import type { CaseDetail } from "@hmcts/deed-poll-api-client";
import { REFERRAL_REASON_LABEL } from "./referrals-view.js";

/**
 * The panel's model, or null when there is no request to show.
 *
 * The reasons keep api's order and its staff wording (`REFERRAL_REASON_LABEL`, which api's `label()` matches). The
 * applicant's words are split into lines so the template keeps their line breaks while escaping every one of them;
 * blank lines are dropped, since they carry no words.
 */
export function buildCitizenRequest(record: CitizenRequestSource): CitizenRequest | null {
  const reasons = record.citizenConsiderations ?? [];
  if (reasons.length === 0) return null;

  const lines = (record.citizenConsiderationDetails ?? "")
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return { reasons: reasons.map((reason) => REFERRAL_REASON_LABEL[reason]), detailLines: lines };
}

export type CitizenRequestSource = Pick<CaseDetail, "citizenConsiderations" | "citizenConsiderationDetails">;

export interface CitizenRequest {
  reasons: string[];
  detailLines: string[];
}
