/**
 * The applicant's request to the court as the partial draws it: the domain's answer (`buildCitizenRequest`) in this
 * app's words. Flag only: nothing here refers the case or fills in a form.
 */
import { buildCitizenRequest, type CitizenRequestSource } from "@hmcts/deed-poll";
import { cy, en } from "./content.js";

/**
 * The panel, or null when the applicant asked for nothing or was never asked.
 *
 * `referHref` is the raise-a-referral page where the calling page already offers that action, and null otherwise, so
 * the panel never offers a referral the page itself withholds (a live referral, an unavailable referrals read, or the
 * raise page itself).
 */
export function citizenRequestPanel(record: CitizenRequestSource, locale: string | undefined, referHref: string | null): CitizenRequestPanel | null {
  const request = buildCitizenRequest(record);
  if (request === null) return null;

  return { ...request, content: locale === "cy" ? cy : en, referHref };
}

export interface CitizenRequestPanel {
  reasons: string[];
  detailLines: string[];
  content: typeof en;
  referHref: string | null;
}
