import type { GAZETTE_PUBLICATION } from "../api/wire.js";

/**
 * The mock's restatement of api's Gazette publication rule (api#294, `GazettePublicationRule`), written once and pinned
 * by `gazette-publication.test.ts`. `publishToLondonGazette` stays the stored column that drives the ready list and the
 * notice date; `gazetteCustomised` and the ticks sit beside it, and `gazettePublication` is derived from the three.
 */
export type GazettePublication = (typeof GAZETTE_PUBLICATION)[number];

/** What a case stores about its publication. `gazetteDetails` is ascending and holds only codes the type can publish. */
export interface StoredGazette {
  publishToLondonGazette: boolean;
  gazetteCustomised: boolean;
  gazetteDetails: number[];
}

export interface GazetteWrite {
  publishToLondonGazette?: boolean;
  gazettePublication?: GazettePublication;
  gazetteDetails?: number[];
}

export type GazetteWriteResult = { ok: true; stored: StoredGazette } | { ok: false; errors: { field: string; message: string }[] };

/** api's sentences, which the case form shows verbatim. */
export const GAZETTE_DETAILS_EMPTY = "Tick at least one detail to publish, or choose Do not publish.";
export const GAZETTE_DETAILS_UNKNOWN = "Choose the details to publish from the list.";
const GAZETTE_CHOICE_CONTRADICTS = "The Gazette publication choice contradicts Publish to London Gazette.";

/**
 * The sheet column each code names, as the case field it is read from. The codes are api's option set: 1 to 27, in the
 * sheet's own order. 27 is the applicant's email, which the form lists first under the applicant's contact details.
 */
export const GAZETTE_DETAIL_FIELD: Readonly<Record<number, string>> = {
  1: "displayReference",
  2: "dateOfApplication",
  3: "dateEnroled",
  4: "type",
  5: "newForename",
  6: "newMiddleName",
  7: "newSurname",
  8: "oldForename",
  9: "oldMiddleName",
  10: "oldSurname",
  11: "maritalStatus",
  12: "nationality",
  13: "nationalitySection",
  14: "nationalitySectionOther",
  15: "applicantBuildingNoName",
  16: "applicantAddress1",
  17: "applicantAddress2",
  18: "applicantTownCity",
  19: "applicantPostcode",
  20: "representativeName",
  21: "representativeCompany",
  22: "representativeBuildingNoName",
  23: "representativeAddress1",
  24: "representativeAddress2",
  25: "representativeTownCity",
  26: "representativePostcode",
  27: "applicantEmail"
};

const ALL_CODES = Object.keys(GAZETTE_DETAIL_FIELD).map(Number);
/** A minor's sheet has no marital status and no applicant address. */
const MINOR_HAS_NO = new Set([11, 15, 16, 17, 18, 19]);
/** Always blank for a transgender minor, whatever is chosen or ticked: the old and new first and middle names. */
const TRANSGENDER_MINOR_BLANK = [5, 6, 8, 9];

/** The choice api reports, derived from the stored columns. */
export function gazettePublicationOf(stored: Pick<StoredGazette, "publishToLondonGazette" | "gazetteCustomised">): GazettePublication {
  if (!stored.publishToLondonGazette) return "DoNotPublish";
  return stored.gazetteCustomised ? "Customise" : "Publish";
}

/** The columns this type's sheet has, which is what a Customise case may tick. */
export function sheetColumnsFor(type: string | null | undefined): number[] {
  const minor = type === "Minor" || type === "MinorTransgender";
  return ALL_CODES.filter((code) => !(minor && MINOR_HAS_NO.has(code)));
}

/** The ticks a type can actually publish: its sheet's columns, less the names of a transgender minor. */
function publishableFor(type: string | null | undefined): number[] {
  return sheetColumnsFor(type).filter((code) => !(type === "MinorTransgender" && TRANSGENDER_MINOR_BLANK.includes(code)));
}

/**
 * The case fields whose cells will be blank on this case's sheet, in the sheet's order. Publish withholds only what a
 * transgender minor never publishes; Customise adds every column of the sheet that is not ticked. A case that is not
 * published has no sheet row, so nothing is withheld from it.
 */
export function gazetteWithheldFor(type: string | null | undefined, stored: StoredGazette): string[] {
  if (!stored.publishToLondonGazette) return [];

  const ticked = new Set(stored.gazetteCustomised ? stored.gazetteDetails : sheetColumnsFor(type));
  const blank = sheetColumnsFor(type).filter((code) => !ticked.has(code) || (type === "MinorTransgender" && TRANSGENDER_MINOR_BLANK.includes(code)));

  return blank.map((code) => GAZETTE_DETAIL_FIELD[code]);
}

/**
 * What a write does to the three stored columns. The choice wins when it is sent, and a boolean that contradicts it is
 * refused on the choice. Details alone mean the stored choice. The old boolean alone is Publish when true (leaving a
 * Customise case as it is, since it is already published) and Do not publish when false. Customise with no usable tick
 * is refused on `gazetteDetails`, as is any code outside 1 to 27.
 */
export function applyGazetteWrite(current: StoredGazette, write: GazetteWrite, type: string | null | undefined): GazetteWriteResult {
  const { gazettePublication, gazetteDetails, publishToLondonGazette } = write;

  if (gazetteDetails?.some((code) => !ALL_CODES.includes(code))) {
    return refusal("gazetteDetails", GAZETTE_DETAILS_UNKNOWN);
  }
  if (gazettePublication !== undefined && publishToLondonGazette !== undefined && (gazettePublication !== "DoNotPublish") !== publishToLondonGazette) {
    return refusal("gazettePublication", GAZETTE_CHOICE_CONTRADICTS);
  }

  const choice = chosen(current, write);
  if (choice !== "Customise") return { ok: true, stored: { publishToLondonGazette: choice === "Publish", gazetteCustomised: false, gazetteDetails: [] } };

  const ticks = trimmed(gazetteDetails ?? current.gazetteDetails, type);
  if (ticks.length === 0) return refusal("gazetteDetails", GAZETTE_DETAILS_EMPTY);

  return { ok: true, stored: { publishToLondonGazette: true, gazetteCustomised: true, gazetteDetails: ticks } };
}

/** A case seeded outside the contract: the same columns, with none of the refusals. */
export function seededGazette(body: GazetteWrite & { gazetteCustomised?: boolean }, type: string | null | undefined): StoredGazette {
  const choice = body.gazettePublication ?? (body.publishToLondonGazette === false ? "DoNotPublish" : body.gazetteCustomised ? "Customise" : "Publish");
  if (choice !== "Customise") return { publishToLondonGazette: choice === "Publish", gazetteCustomised: false, gazetteDetails: [] };

  return { publishToLondonGazette: true, gazetteCustomised: true, gazetteDetails: trimmed(body.gazetteDetails ?? [], type) };
}

function chosen(current: StoredGazette, write: GazetteWrite): GazettePublication {
  if (write.gazettePublication !== undefined) return write.gazettePublication;
  const stored = gazettePublicationOf(current);
  // api's gate lets the boolean decide first, so a false one wins over ticks sent beside it.
  if (write.publishToLondonGazette === false) return "DoNotPublish";
  if (write.gazetteDetails !== undefined && stored === "Customise") return "Customise";
  if (write.publishToLondonGazette === true) return stored === "Customise" ? "Customise" : "Publish";

  return stored;
}

function trimmed(codes: readonly number[], type: string | null | undefined): number[] {
  const allowed = new Set(publishableFor(type));
  return [...new Set(codes)].filter((code) => allowed.has(code)).sort((a, b) => a - b);
}

function refusal(field: string, message: string): GazetteWriteResult {
  return { ok: false, errors: [{ field, message }] };
}
