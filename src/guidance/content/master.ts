/**
 * The Master guides, pages 16 to 19 of the draft `proposed-wording-master.md` (12-07, kept in the workspace repo's
 * `.context/deed-poll-admin/job-cards/`, not here). `order` is the draft's page number.
 *
 * `audience: "judicial"` and no `requires`: a Master is anyone `GET /me` says is judicial, and a member of staff who is
 * also judicial sees these as well. Two corrections to the draft, checked in code: api sends no email when a direction
 * is recorded (it writes the office a case note), so the draft's "the applicant may be emailed" is left out; and the
 * form asks the Gazette question before Directions/Reasons, so the steps follow the form.
 */
import type { Guide } from "../guide.js";

export const MASTER_GUIDES: readonly Guide[] = [
  {
    slug: "your-referrals",
    title: "Your referrals",
    summary: "What My referrals shows, and in what order.",
    audience: "judicial",
    contexts: ["my-referrals"],
    order: 16,
    blocks: [
      { kind: "paragraph", text: "After you sign in you land on My referrals. It lists only the referrals sent to you." },
      {
        kind: "list",
        items: [
          "Urgent referrals come first.",
          "Awaiting your direction: grouped by the day they were sent. Each shows the date its direction is due.",
          "Directed, awaiting the office: referrals you have given a direction on that the office has not yet closed."
        ]
      },
      { kind: "paragraph", text: "Each row shows the reasons for the referral and the date it was sent, not the applicant's name." }
    ]
  },
  {
    slug: "reading-a-referral",
    title: "Reading a referral",
    summary: "What a referral shows you.",
    audience: "judicial",
    contexts: ["judicial-referral"],
    order: 17,
    blocks: [
      {
        kind: "paragraph",
        text: "Open a referral to see, in this order: the application's details, the referral (its reasons, urgency and notes from the court), and the supporting documents. Documents open in a viewer, and you can download the original."
      },
      { kind: "paragraph", text: "The page is read only. The only thing you can do on it is record, change or withdraw your direction." }
    ]
  },
  {
    slug: "recording-a-direction",
    title: "Recording a direction",
    summary: "How to give your direction on a referral.",
    audience: "judicial",
    contexts: ["judicial-referral", "direction"],
    order: 18,
    blocks: [
      {
        kind: "steps",
        items: [
          "On the referral, choose Record a direction.",
          "Say whether you approve or reject the application. This is recorded against the application as your decision.",
          "If you approve, say whether there are any changes to the standard publications in the Gazette. There is no default: you must choose.",
          "Write your directions or reasons (up to 4,000 characters). If there are changes to the publication, say whether to publish nothing or what to publish. Reasons for a rejection are optional.",
          "Choose Continue, check your answers, then choose Confirm and record the direction."
        ]
      },
      { kind: "paragraph", text: "When you record a direction you confirm that it is yours. The office is told." }
    ]
  },
  {
    slug: "changing-or-withdrawing-a-direction",
    title: "Changing or withdrawing a direction",
    summary: "What you can do with a direction until the office closes the referral.",
    audience: "judicial",
    contexts: ["judicial-referral"],
    order: 19,
    blocks: [
      {
        kind: "paragraph",
        text: "Until the office closes the referral, you can change your direction or withdraw it. If you change it, your earlier direction stays on record and the office is told. If you withdraw it, the referral stays with you and you can record a new direction."
      },
      {
        kind: "paragraph",
        text: "Once the office has closed the referral you can no longer change it, and the page says the referral is no longer available."
      }
    ]
  }
];
