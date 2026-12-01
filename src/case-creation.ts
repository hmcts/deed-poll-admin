/**
 * Whether this deployment offers case creation: the case list's New case button and the form at
 * `/deed-polls/new`.
 *
 * Off in prod until api's references have a range of their own (Steve, 2026-11-30): the Power App still
 * allocates KBDP serials from 00001 each year, so a reference api allocated there would duplicate a Power App
 * case not yet migrated. api refuses the create there itself with a 409 (`CASE_CREATION_ENABLED`), and that
 * refusal is the control. This setting only stops the page offering what api will refuse, and the form handles
 * api's 409 in case the two settings ever disagree.
 *
 * `=== true` so a value that did not parse as a boolean reads as off.
 */
import config from "config";

export function caseCreationEnabled(): boolean {
  return config.get<boolean>("caseCreation.enabled") === true;
}
