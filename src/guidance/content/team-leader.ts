/**
 * The Team leader guides, pages 11 to 14a of the draft `proposed-wording-team-leader-delivery-manager.md` (12-07, kept
 * in the workspace repo's `.context/deed-poll-admin/job-cards/`, not here). `order` is the draft's page number.
 *
 * Each guide's `requires` is checked against the capability table in `CLAUDE.md`: sending referrals is
 * `ALLOCATE_REFERRALS`, the Gazette is `ACCESS_GAZETTE`, and the team checks guide is `VIEW_MANAGEMENT_INFORMATION`,
 * which Team leaders and Delivery Managers hold and nobody else. Page 14a is every member of staff's (deleting one
 * document needs no capability), so it has no `requires`. The open questions use the plan's bracketed wording: the
 * business decides how Masters are chosen (B3); the four workbooks are stated (B6) and tag the Gazette guide
 * provisional; the retention and sampling rules are the business's (B5), which tags the team checks guide.
 */
import { ACCESS_GAZETTE, ALLOCATE_REFERRALS, VIEW_MANAGEMENT_INFORMATION } from "@hmcts/deed-poll";
import type { Guide } from "../guide.js";

export const TEAM_LEADER_GUIDES: readonly Guide[] = [
  {
    slug: "sending-referrals-to-a-master",
    title: "Sending referrals to a Master",
    summary: "Check the referrals caseworkers have raised and send each one to a Master.",
    audience: "staff",
    requires: ALLOCATE_REFERRALS,
    contexts: ["referral-queue"],
    order: 11,
    blocks: [
      {
        kind: "paragraph",
        text: "Caseworkers raise referrals; you send them. Open Referrals from the case list. The screen has two tabs: To send and With a Master."
      },
      { kind: "heading", text: "To send" },
      { kind: "paragraph", text: "This lists the referrals waiting to be sent, urgent first, then the longest waiting. Keep to that order." },
      {
        kind: "steps",
        items: [
          "Open a referral to check it: the application's details, the reasons and the documents.",
          "Tick the referrals to send, and choose the Master for each one from the list on its row. There is no default.",
          "Review the selection, then choose Send referrals."
        ]
      },
      {
        kind: "paragraph",
        text: 'Referrals are sent in windows. The panel at the top says whether a window is open, when it closes or next opens, and how many referrals have been sent out of the limit, for example "3 of 10 referrals sent." Inside a window it also shows how many each Master has been sent. Once the limit is reached, no more can be sent until the next window.'
      },
      {
        kind: "paragraph",
        text: "The service has no rota. How Masters are chosen is for the business to decide. A Master marked as not available in Service settings cannot be chosen."
      },
      { kind: "heading", text: "With a Master" },
      {
        kind: "paragraph",
        text: "This lists the referrals already sent. You can reassign one to another Master. Each shows the date its direction is due. That period is set in Service settings (1 to 30 days, seven by default), so read the date on the referral rather than counting the days yourself. A referral that is not directed in time goes back to To send."
      }
    ]
  },
  {
    slug: "sending-notices-to-the-gazette",
    title: "Sending notices to the Gazette",
    summary: "Review the applications ready for the London Gazette and send them in one email.",
    audience: "staff",
    requires: ACCESS_GAZETTE,
    contexts: ["gazette", "gazette-batch", "gazette-requests"],
    order: 12,
    provisional: true,
    blocks: [
      { kind: "paragraph", text: "The Gazette page lists the applications ready for the Gazette, those enrolled longest ago first." },
      {
        kind: "steps",
        items: [
          "Check Gazette requests first. Some applications may already belong to an earlier request.",
          "Choose Review and select applications.",
          "For each application, view its details (they open in a new tab) and complete the checklist. All five checks are needed before you can select it.",
          "Choose Check selected applications. Check the recipient, the number of adult and minor applications and the time the confirmation expires.",
          "Tick the confirmation and choose Confirm and send email."
        ]
      },
      {
        kind: "list",
        items: [
          "The application is enrolled.",
          "There is no open referral or unresolved query against the application.",
          "The former and new names match the application's declaration.",
          "There is no outstanding document or witness issue recorded against the application.",
          "You have checked the application and it is ready to be sent to the Gazette."
        ]
      },
      {
        kind: "callout",
        variant: "inset",
        text: "The Master's direction, and any details that will be left blank on the Gazette sheet, are shown beside the checklist. Read them before you complete it."
      },
      {
        kind: "paragraph",
        text: "One email carries download links for up to four password-protected workbooks: adult referred, adult not referred, minor referred and minor not referred. A group with no applications has no file, and the email says so. Sending sets each application's notice sent date."
      },
      {
        kind: "paragraph",
        text: "The files are kept for a limited time (90 days by default, set when the service is deployed, not in Service settings). After that the email cannot be resent."
      },
      { kind: "heading", text: "If something goes wrong" },
      {
        kind: "table",
        caption: "What the page says, and what to do",
        head: ["The page says", "What to do"],
        rows: [
          [
            "The request outcome is unknown, or the email may have been sent",
            "Do not send again. Open the request from Gazette requests and check its status. Contact support if it stays uncertain."
          ],
          ["The email has not been sent", "Confirm and send the email again."],
          ["Sent", "The email was accepted for sending. This does not confirm it was delivered or published."]
        ]
      },
      {
        kind: "paragraph",
        text: "Past sends are listed under History. A request can be resent from its page while its spreadsheets are still kept. A resend does not change any notice sent date."
      },
      {
        kind: "paragraph",
        text: "The old job card used three reports (adult not referred, adult referred and minor). The new batch has four workbooks, because minor referred and minor not referred are now separate."
      }
    ]
  },
  {
    slug: "checking-the-teams-work",
    title: "Checking the team's work",
    summary: "Saved queries, management information, privacy, and deleting notes and witnesses.",
    audience: "staff",
    requires: VIEW_MANAGEMENT_INFORMATION,
    contexts: ["case-notes"],
    order: 13,
    provisional: true,
    blocks: [
      {
        kind: "list",
        items: [
          "Saved queries: use them for the checks you do regularly, for example cases with a Master's decision received. Save one from the case list. Team leaders and Delivery Managers manage the shared queries.",
          "Management information: tables, charts and downloads for volumes, how long each stage takes, time to completion and referral outcomes.",
          "Privacy: you can change an application's privacy setting; caseworkers cannot. A new application for a transgender minor is made private automatically.",
          "Deleting a note or a witness: Team leaders and Delivery Managers can; caseworkers cannot."
        ]
      },
      { kind: "paragraph", text: "Sampling checks, and the rules for keeping and disposing of records, are set by the business, not by this service." }
    ]
  },
  {
    slug: "deleting-a-document",
    title: "Deleting a document",
    summary: "Permanently delete one supporting document from an application.",
    audience: "staff",
    contexts: ["case-documents"],
    order: 14,
    blocks: [
      {
        kind: "steps",
        items: [
          "On the Documents tab, choose Delete beside the document.",
          "Give the reason. It is kept in the case notes, so do not include anything you do not need.",
          "Confirm. The document is deleted permanently and cannot be restored."
        ]
      },
      {
        kind: "paragraph",
        text: "A document that is currently being used by the service cannot be deleted until that work has finished: try again later. Only a page that says the document was deleted means it has gone."
      }
    ]
  }
];
