import { GAZETTE_DETAIL_GROUPS, GAZETTE_DETAIL_LABEL } from "./enums/dynamics-values.js";

/**
 * api's sentence for a Customise save that ticks nothing (api#294, `GazettePublicationRule`), shown on `gazetteDetails`
 * before any write so the caseworker is not sent to api to learn it.
 */
export const GAZETTE_DETAILS_EMPTY = "Tick at least one detail to publish, or choose Do not publish.";

/** A minor's sheet has no marital status and no applicant address. */
const MINOR_HAS_NO = new Set([11, 15, 16, 17, 18, 19]);

/** The old and new first and middle names, which api always leaves blank for a transgender minor. */
const TRANSGENDER_MINOR_BLANK = new Set([5, 6, 8, 9]);

export interface GazetteDetailGroup {
  heading: string | null;
  options: { value: string; text: string; checked: boolean }[];
}

/**
 * The details the form offers for a type. This restates which columns a minor's sheet has, which is a presentation
 * rule; api's `GazettePublicationRule` is the source and stays authoritative: it drops any other tick, and the batch
 * review shows api's own `gazetteWithheld`. `gazette-publication.test.ts` names the codes.
 */
export function gazetteDetailGroups(type: unknown, ticked: number[]): GazetteDetailGroup[] {
  const minor = type === "Minor" || type === "MinorTransgender";
  const blank = type === "MinorTransgender";
  return GAZETTE_DETAIL_GROUPS.map((group) => ({
    heading: group.heading,
    options: group.codes
      .filter((code) => !(minor && MINOR_HAS_NO.has(code)) && !(blank && TRANSGENDER_MINOR_BLANK.has(code)))
      .map((code) => ({ value: String(code), text: GAZETTE_DETAIL_LABEL[code], checked: ticked.includes(code) }))
  })).filter((group) => group.options.length > 0);
}

/** Whether the type's first and middle names are never published, which the form says instead of offering them. */
export function isTransgenderMinor(type: unknown): boolean {
  return type === "MinorTransgender";
}
