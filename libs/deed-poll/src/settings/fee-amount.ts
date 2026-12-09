import { PROCESS_SETTINGS_LIMITS } from "@hmcts/deed-poll-api-client";

// Whole pounds and at most two decimal places. A pound sign, thousands commas, an exponent and a bare "12." or ".5"
// are refused rather than guessed at; four digits of pounds is already past api's £1,000 ceiling.
const POUNDS = /^(\d{1,4})(?:\.(\d{1,2}))?$/;
const PENCE_PER_POUND = 100;

/**
 * The Delivery Manager's fee in pounds, as typed, to api's whole pence, or null when it is not a fee api would store
 * (1 to 100000 pence). Converted by its digits, never through a floating-point multiply, so `12.505` cannot round.
 */
export function penceFromPounds(text: string): number | null {
  const match = POUNDS.exec(text.trim());
  if (!match) return null;
  const [, pounds, fraction = ""] = match;
  const pence = Number(pounds) * PENCE_PER_POUND + Number(fraction.padEnd(2, "0"));
  return pence >= PROCESS_SETTINGS_LIMITS.minFeePence && pence <= PROCESS_SETTINGS_LIMITS.maxFeePence ? pence : null;
}

/** Stored pence as pounds and pence for the form and the page, `1300` reading `13.00`. */
export function poundsFromPence(pence: number): string {
  const whole = Math.trunc(pence / PENCE_PER_POUND);
  const rest = String(pence % PENCE_PER_POUND).padStart(2, "0");
  return `${whole}.${rest}`;
}
