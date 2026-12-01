import { DELETION_NOTE_LIMITS, DELETION_REASON, type DeletionReason } from "@hmcts/deed-poll-api-client";
import { z } from "zod";

// The page draws a radio per reason and bounds its textarea by api's limits, and reaches api's vocabulary only here.
export { DELETION_REFUSAL_CODE } from "@hmcts/deed-poll-api-client";
export { DELETION_NOTE_LIMITS, DELETION_REASON };

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Reads the confirmation form's two controls into what api's `CreateDeletionRequest` takes from a person. Each must
 * be one string: a repeated control (an array) or a bracketed name (an object) is refused, never stringified. The
 * note follows api's rule exactly, so a note this accepts is one api accepts: spaces trimmed, then 10 to 500
 * characters counted as code points, with no control character (tabs and line breaks included) and no lone
 * surrogate. A line break is refused rather than rewritten, because the note is audit text in the Delivery
 * Manager's own words. The case's `lastChangedOn` is not a control: it travels in the signed journey.
 */
export function deletionFormSchema(messages: DeletionFormMessages) {
  return z.object({
    reason: z.enum(DELETION_REASON, { error: messages.reason }),
    note: z
      .string({ error: messages.noteRequired })
      .transform(trimOrdinarySpaces)
      .superRefine((note, context) => {
        const message = noteRefusal(note, messages);
        if (message) context.addIssue({ code: "custom", message });
      })
  });
}

// api trims ordinary spaces only (`CreateDeletionRequest.note`), leaving tabs and line breaks for validation.
function trimOrdinarySpaces(note: string): string {
  let start = 0;
  let end = note.length;
  while (note[start] === " ") start++;
  while (end > start && note[end - 1] === " ") end--;
  return note.slice(start, end);
}

function noteRefusal(note: string, messages: DeletionFormMessages): string | null {
  if (note === "") return messages.noteRequired;
  if (hasControlCharacter(note) || LONE_SURROGATE.test(note)) return messages.noteCharacters;
  const length = [...note].length;
  if (length < DELETION_NOTE_LIMITS.minLength) return messages.noteTooShort;
  if (length > DELETION_NOTE_LIMITS.maxLength) return messages.noteTooLong;
  return null;
}

// Java's `Character.isISOControl`, which api applies: C0, DEL and C1.
function hasControlCharacter(text: string): boolean {
  return [...text].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f));
  });
}

export interface DeletionFormMessages {
  reason: string;
  noteRequired: string;
  noteCharacters: string;
  noteTooShort: string;
  noteTooLong: string;
}

export type DeletionFormInput = { reason: DeletionReason; note: string };
