/**
 * The Delivery Manager guides, pages 14b and 15 of the draft `proposed-wording-team-leader-delivery-manager.md` (12-07,
 * kept in the workspace repo's `.context/deed-poll-admin/job-cards/`, not here).
 *
 * Page 14b is application deletion, `DELETE_APPLICATION`, split from page 14a (one document, every member of staff)
 * because a guide has one access rule (plan Development Approach 12). Its `order` is 14.5 so it lists straight after
 * 14a. Page 15 is Service settings, `MANAGE_PROCESS_CONFIG`. The draft's open question on when to delete is answered by
 * the two reasons the deletion form offers; the retention rules stay the business's (B5), so 14b is provisional.
 */
import { DELETE_APPLICATION, MANAGE_PROCESS_CONFIG } from "@hmcts/deed-poll";
import type { Guide } from "../guide.js";

export const DELIVERY_MANAGER_GUIDES: readonly Guide[] = [
  {
    slug: "deleting-an-application",
    title: "Deleting an application",
    summary: "Delete an application created in error or a duplicate, and restore one deleted by mistake.",
    audience: "staff",
    requires: DELETE_APPLICATION,
    contexts: [],
    order: 14.5,
    provisional: true,
    blocks: [
      {
        kind: "paragraph",
        text: "Delete an application only when it was created in error or is a duplicate. Other rules for keeping and disposing of records are set by the business, not by this service."
      },
      {
        kind: "steps",
        items: [
          "On the application, choose Delete application.",
          "Choose the reason and write a note. The note is kept after the application has gone, so do not include the applicant's personal details.",
          "Confirm. You are taken to the deletion's status page."
        ]
      },
      {
        kind: "paragraph",
        text: "A deleted application can be restored, with nothing lost, during the grace period: 14 days unless a Delivery Manager has changed it in Service settings (1 to 90 days). Open the deletion's status page and choose Restore application."
      },
      {
        kind: "callout",
        variant: "warning",
        text: "Once the grace period ends you can no longer restore the application, but that does not mean the deletion has finished. Only the status page saying Application deleted means it is complete."
      }
    ]
  },
  {
    slug: "service-settings",
    title: "Service settings",
    summary: "The values that affect every case: the referral process, the Gazette recipient, Masters and more.",
    audience: "staff",
    requires: MANAGE_PROCESS_CONFIG,
    contexts: ["settings"],
    order: 15,
    blocks: [
      {
        kind: "callout",
        variant: "warning",
        text: "Service settings affects every case. Change it deliberately, and save each section before you change another: unsaved changes in other sections are lost."
      },
      {
        kind: "table",
        caption: "The sections of Service settings",
        head: ["Section", "What it sets"],
        rows: [
          [
            "Referral process",
            "How long a Master has to give a direction (1 to 30 days), how often a Master is reminded (1 to 168 hours), how many referrals can be sent in each window (1 to 100), and the morning and afternoon windows (UK time, on weekdays that are not bank holidays)."
          ],
          ["London Gazette recipient", "The email address at the Gazette that receives publication requests. Use the Gazette's own address, not the court's."],
          [
            "Masters",
            "Add a Master, and mark one as available or not. A Master is matched to their account the first time they sign in with that email address. A Master who is not available is sent no new referrals; the ones they have stay with them."
          ],
          ["Bank holidays", "Referral windows do not run on these days."],
          ["Application deletion", "The grace period for restoring a deleted application. A change applies only to later deletions."],
          ["Drafts", "How long a citizen's saved, part-finished application is kept before it is deleted."],
          [
            "Citizen fee",
            "The fee, in pounds, a citizen pays to submit an application online. Citizens cannot pay until a fee is set. Once set it can be changed but not cleared, and a change applies only to payments started after it."
          ],
          ["Staff", "Staff are added, and their access changed, in the IDAM user dashboard, not here."]
        ]
      }
    ]
  }
];
