/**
 * The caseworker guides, pages 1 to 10 of the drafts `proposed-wording-caseworker-1.md` and `-2.md` (12-07, kept in
 * the workspace repo's `.context/deed-poll-admin/job-cards/`, not here). `order` is the draft's page number.
 *
 * The open business questions use the plan's bracketed wording (`docs/plans/20261207-staff-guidance.md`, B1 to B12):
 * a guide holding a B1 list or an unenforced referral rule is `provisional`; the defective-return email says to ask a
 * Team leader (B2); the paper refund route is left out (B4); the email-then-date order is the current one (B7). The
 * citizen-route and paper-creation instructions are `aat-only` blocks until those flows are released. Cross-references
 * name the other guide's title, because a reader never sees the drafts' page numbers.
 */
import type { Guide } from "../guide.js";

export const CASEWORKER_GUIDES: readonly Guide[] = [
  {
    slug: "how-a-case-moves-along",
    title: "How a case moves along",
    summary: "What a case's state means, and the date to record to move it on.",
    audience: "staff",
    contexts: ["case-application"],
    order: 1,
    blocks: [
      {
        kind: "paragraph",
        text: "A case's state is worked out from the dates on it. You do not choose the state. To move a case on, you record the date for what has happened."
      },
      {
        kind: "table",
        caption: "Dates and states",
        head: ["What has happened", "Date to record", "The case then reads"],
        rows: [
          ["You have asked the applicant for documents or information", "Date awaiting further docs/info (Application tab)", "Awaiting further docs"],
          ["You have asked the applicant to sign the deed", "Signature requested date (Signature tab)", "Awaiting signature"],
          ["You have received the signed deed", "Signature received date (Signature tab)", "Awaiting enrolment"],
          [
            "The case needs a Master",
            "Raise a referral (Referrals section). No date to record",
            "The case state does not change. The referral's own status shows beside it"
          ],
          ["The deed is enrolled", "Date enrolled (Enrolment tab)", "Enroled"],
          ["The application is returned", "Date returned (Return tab)", "Returned"]
        ]
      },
      {
        kind: "paragraph",
        text: "The state is read in a fixed order, from the top: Returned, Enroled, Awaiting enrolment (signature received), Awaiting signature (signature requested), Referred to Master, Ready for Master, Awaiting further docs, then Received. The first one that has a date is the state, whatever the dates' order in time. So if a case has a signature requested date, recording an awaiting further docs date will not change what it reads. Referred to Master and Ready for Master come only from dates on older cases, which are now read-only: you cannot record them, but while an older case still holds one, it reads that state ahead of Awaiting further docs."
      },
      {
        kind: "paragraph",
        text: "The Awaiting further docs/info date is in the General section of the Application tab. The Signature, Enrolment and Return dates are on their own tabs. The old Referral to Master tab has gone: a case's referral is on the Referrals section, and older cases show their earlier referral there as read-only history."
      }
    ]
  },
  {
    slug: "checking-a-new-application",
    title: "Checking a new application",
    summary: "The documents an application needs, what else to check, and when to return it.",
    audience: "staff",
    contexts: ["case-documents"],
    order: 2,
    provisional: true,
    blocks: [
      {
        kind: "paragraph",
        availability: "aat-only",
        text: "Applications from the online service: the applicant has already paid, so you do not need to check payment. Open the case and check the documents."
      },
      {
        kind: "paragraph",
        availability: "aat-only",
        text: "Paper applications: create the case from New application, upload the documents on the Documents tab, and process the payment before you go any further. Record how it arrived (Post or Counter) and the Fee reference in the General section of the Application tab, with Date received."
      },
      { kind: "heading", text: "Documents an adult applicant needs" },
      {
        kind: "list",
        items: [
          "Birth certificate copy, or an in-date valid passport, or a certificate of naturalisation",
          "Adoption documents, if adopted",
          "Marriage or civil partnership certificate copy, if married or in a civil partnership",
          "A letter of consent from the husband, wife or partner, or an affidavit if they cannot get it",
          "Decree absolute or final order copy, if divorced",
          "The husband, wife or partner's death certificate copy, if widowed"
        ]
      },
      { kind: "heading", text: "Documents a child applicant needs" },
      {
        kind: "list",
        items: [
          "The child's full birth certificate copy",
          "Adoption documents, if adopted",
          "If the parent's surname on the birth certificate differs from their current one, the marriage certificate showing the change",
          "A letter of agreement from a new partner, if the parent is in a new relationship",
          "A letter of agreement from the child, if aged 16 or 17",
          "A court order, if the other parent has not agreed"
        ]
      },
      { kind: "heading", text: "Also check" },
      {
        kind: "list",
        items: [
          "The witness is not related to the applicant.",
          "Names are in full, with no titles.",
          "If a solicitor was used, the solicitor is not also the declarant.",
          "Paper applications: the applicant was not born in Scotland. We cannot process those: do not go further, and arrange a refund by hand (see Returning an application).",
          "The signatures are wet ink.",
          "A legal representative has given their SRA number, and the commissioner for oaths' stamp is on the form."
        ]
      },
      {
        kind: "paragraph",
        availability: "aat-only",
        text: "A Scotland-born application should be stopped by the online service, so you should not see one from there."
      },
      { kind: "paragraph", text: "The full set of checks before enrolment is in Enrolling an application." },
      { kind: "heading", text: "Return the application, do not ask for more, when" },
      {
        kind: "list",
        items: [
          "There are crossings out on the forms.",
          "A witness is related to the applicant.",
          "The new name is spelled differently on different pages.",
          "Names are not written in full.",
          "A title or capital letters have been changed."
        ]
      },
      {
        kind: "callout",
        variant: "inset",
        text: "These lists are copied from the old job card and have not yet been approved by the business."
      },
      {
        kind: "paragraph",
        text: "If the documents are fine, go to Asking the applicant to sign. If something is missing or wrong, go to Asking for missing documents or information. If the application is defective, go to Returning an application."
      }
    ]
  },
  {
    slug: "asking-for-missing-documents",
    title: "Asking for missing documents or information",
    summary: "Record the date, then send the Chase missing documents email.",
    audience: "staff",
    contexts: ["case-emails", "case-application"],
    order: 3,
    blocks: [
      {
        kind: "steps",
        items: [
          "On the Application tab, record Date awaiting further docs/info. A case that already has a later step recorded (for example a signature requested date) will not read as Awaiting further docs.",
          "Open the Emails tab and choose Chase missing documents.",
          "Check the preview, then send. The email goes to the address on the case: check it is right before you send.",
          "When the applicant replies, add the new documents on the Documents tab and note what arrived in the case notes. Save any email they sent as a note, as incoming email is not stored anywhere else."
        ]
      },
      {
        kind: "paragraph",
        text: "Sending the email does not record any date. Record the date first, as in step 1."
      },
      {
        kind: "paragraph",
        text: "If Chase missing documents is not offered, the Emails section says why. It may be that the case is not in Awaiting further docs (record the date first, and check no later step is recorded), or that the email is not available in this environment. Read the reason before you change anything."
      }
    ]
  },
  {
    slug: "asking-the-applicant-to-sign",
    title: "Asking the applicant to sign",
    summary: "Send Forms for completion, then record the signature requested date.",
    audience: "staff",
    contexts: ["case-emails", "case-signature"],
    order: 4,
    blocks: [
      {
        kind: "steps",
        items: [
          "Open the Emails tab and choose Forms for completion for an adult, or the one for a child. The deed is made for you and attached. You no longer make it in Word.",
          "Check the preview, then send.",
          "Then record Signature requested date on the Signature tab. Do this after sending: once the date is recorded, the email is no longer offered, so you cannot send it by mistake a second time.",
          "When the signed deed comes back, record Signature received date. If the case needs a Master, raise a referral after that."
        ]
      },
      {
        kind: "callout",
        variant: "warning",
        text: "Do not send the email twice. The applicant would hold two documents that look like the deed."
      }
    ]
  },
  {
    slug: "when-a-case-needs-a-master",
    title: "When the case needs a Master",
    summary: "The reasons to refer a case, and what to do before you refer it.",
    audience: "staff",
    contexts: ["case-signature", "case-referrals"],
    order: 5,
    provisional: true,
    blocks: [
      {
        kind: "paragraph",
        text: "Refer the case if any of these is true. These are the business's rules; the service does not check them for you. The policy is that every child's application is referred, but the service does not stop you if it is not."
      },
      {
        kind: "list",
        items: [
          "the applicant is a child (all child cases are referred)",
          "the applicant is unsure of their name",
          "the applicant has asked for the notice to be published in the Gazette",
          "the applicant has not been known by the name for ten years, and has sworn an affidavit",
          "a child's application lacks agreement from everyone with parental responsibility and a court order has been provided"
        ]
      },
      {
        kind: "paragraph",
        text: "Before referring: upload the statutory declaration, exhibit cover sheets (and the affidavit for a child) and enter the witness details on the Witnesses tab. You raise the referral; a Team leader or Delivery Manager sends it to a Master. You do not choose the Master. How to do it is in Raising a referral."
      }
    ]
  },
  {
    slug: "raising-a-referral",
    title: "Raising a referral",
    summary: "Raise a referral, follow it, and withdraw it if you need to.",
    audience: "staff",
    contexts: ["case-referrals", "referral-raise", "referral-detail"],
    order: 6,
    blocks: [
      {
        kind: "paragraph",
        text: "Before you start, make sure you have: uploaded the statutory declaration and exhibit cover sheets (and the affidavit for a child), entered the witness details on the Witnesses tab, and recorded the Signature received date."
      },
      {
        kind: "steps",
        items: [
          "On the Referrals section, choose to raise a referral.",
          "Tick every reason that applies. More than one can be true.",
          "If you tick Other, say why in the notes. If you mark the referral Urgent, give the reason.",
          "Submit."
        ]
      },
      {
        kind: "paragraph",
        text: "You do not choose a Master and you do not email anyone. The referral shows as Waiting to be sent. A Team leader or Delivery Manager checks it and sends it to a Master. Once sent it shows With and the Master's name, and the date the direction is due."
      },
      {
        kind: "paragraph",
        text: "Raising a referral does not change the case's state, and there is no Date ready for Master or Date referred to record any more. Look at the referral's status on the Referrals section instead."
      },
      {
        kind: "paragraph",
        text: "You can open the referral at any time to see how far it has got. You can withdraw a referral while it is Waiting to be sent or With a Master. You cannot withdraw one that is Decided: the direction has to be actioned. After a withdrawal you can raise a new referral."
      },
      {
        kind: "paragraph",
        text: "If the Master does not give a direction in time, the referral goes back to the queue. You do not need to do anything."
      }
    ]
  },
  {
    slug: "when-the-master-has-given-a-direction",
    title: "When the Master has given a direction",
    summary: "What to do with a Decided referral, and recording the applicant's response.",
    audience: "staff",
    contexts: ["case-referrals", "referral-detail"],
    order: 7,
    blocks: [
      {
        kind: "paragraph",
        text: "A referral that comes back from the Master reads Decided. This is work for you, not an outcome."
      },
      {
        kind: "steps",
        items: [
          "Open the referral and read the direction in full.",
          "Do what it says (see below).",
          "When the direction has been carried out, choose Mark direction as actioned and confirm."
        ]
      },
      {
        kind: "list",
        items: [
          "Approved: the application goes on to enrolment (see Enrolling an application). The Master's direction, including any change to the Gazette notice, is shown on the Enrolment tab when you enrol, so you can see it.",
          "Rejected: go to Returning an application. The Application rejected email quotes the Master and tells the applicant a refund is being started.",
          "The applicant must agree first: send Request confirmation to proceed from the Emails tab, then wait for the answer (below)."
        ]
      },
      { kind: "heading", text: "Waiting for the applicant to agree" },
      {
        kind: "paragraph",
        text: "When you have asked the applicant to confirm, the referral shows that it is waiting for an answer. When they reply, choose Record applicant response on the referral and choose The applicant wants to proceed or The applicant does not want to proceed. You can add a note saying how and when they replied; it is saved as a case note."
      },
      {
        kind: "callout",
        variant: "warning",
        text: "You cannot change or replace the response once it is recorded, so check before you submit."
      }
    ]
  },
  {
    slug: "returning-an-application",
    title: "Returning an application",
    summary: "Record the return, tell the applicant, and record the refund.",
    audience: "staff",
    contexts: ["case-return-refund", "case-emails"],
    order: 8,
    blocks: [
      {
        kind: "paragraph",
        text: "Return an application when the Master rejects it, or when it is defective (see Checking a new application)."
      },
      {
        kind: "steps",
        items: [
          "On the Return tab, record Date returned and the Return reason.",
          "Tell the applicant. If the Master rejected it, send the Application rejected email. If it is defective and no Master was involved, ask your Team leader how to tell the applicant: an email for this is being created.",
          "Refund the applicant. Refunds are not made by this service. Make the refund in GOV.UK Pay, then record Refund amount, Date of refund and Refund reference on the Refund tab."
        ]
      },
      { kind: "paragraph", text: "The case then reads Returned." }
    ]
  },
  {
    slug: "enrolling-an-application",
    title: "Enrolling an application",
    summary: "The checks before enrolment, stamping and posting, and recording the enrolment.",
    audience: "staff",
    contexts: ["case-enrolment"],
    order: 9,
    blocks: [
      {
        kind: "paragraph",
        text: "From the business's enrolment job card. Open the case list, choose the Awaiting enrolment filter, and open the case."
      },
      { kind: "heading", text: "Checks before enrolment" },
      { kind: "paragraph", text: "Check the application form and the documents. The application is ready only if every check passes." },
      {
        kind: "list",
        items: [
          "The old name matches the proof of citizenship. The old and new names are in full and the same throughout.",
          "Place of birth on the British passport (paper applications). If the applicant was born in Scotland we cannot process it: do not enrol, and arrange a refund by hand (see Returning an application).",
          "All signatures are wet ink. This is mandatory.",
          "The witnesses and the declarant are not related to the applicant.",
          "An affidavit has been submitted: if so, the application must be referred to a Master (see Raising a referral).",
          "The supporting documents are all there: marriage certificate, final order of divorce, consent letter, court order for a child's application, adoption certificate, the child's full birth certificate and so on.",
          "The declarant has known the applicant for 10 years or more. If not, check that the application was referred and the Master gave permission. If it was not, raise a referral: the application is not ready for enrolment.",
          "A legal representative has given their SRA number.",
          "The commissioner for oaths is registered: the form carries their official stamp. If it does not, search for them by name, or ask the applicant for their serial number.",
          "Read the notes and correspondence for any change of address, and update the record.",
          "Payment has been received: GOV.UK Pay, a card payment confirmation email, or a cheque (with the postal slip where there is one).",
          "Decide whether the deed is to be published in the Gazette (see Recording it, below)."
        ]
      },
      {
        kind: "paragraph",
        availability: "aat-only",
        text: "Online applications are already paid. A Scotland-born application should be stopped by the online service, so you should not see one from there."
      },
      { kind: "heading", text: "Stamping and sealing" },
      { kind: "paragraph", text: "If all checks pass, stamp and seal by hand. Which forms depends on the application:" },
      {
        kind: "table",
        caption: "Forms to seal",
        head: ["Applicant", "Deed Poll Certificate", "Statutory Declaration"],
        rows: [
          ["Adult", "LOC020", "LOC021"],
          ["Child", "LOC022", "LOC024"]
        ]
      },
      {
        kind: "paragraph",
        text: "Make sure the right forms are sealed before you go on. Scan the stamped Deed Poll Certificate and Statutory Declaration as PDF files and upload them on the Documents tab, so a copy exists if the applicant asks for an office copy later. Use the document type Enrolled Deed for the certificate."
      },
      { kind: "heading", text: "The cover letter and posting" },
      {
        kind: "steps",
        items: [
          "Complete the cover letter, Change of Name Deed Confirmation Cover Letter. There are three versions: adult, child, and child (transgender). Add the applicant's name and postal address. For now the letters are made outside the service; the service is to generate them, and this guide will change when it does.",
          "Print it and send it with the enrolled certificate: second-class post for standard applications; first-class post for expedited (urgent) applications; DX tracked service or recorded delivery if original documents are being returned (a passport, birth certificate and so on).",
          "Upload a copy of the letter, as a PDF, on the Documents tab, so the case keeps a full electronic record."
        ]
      },
      { kind: "heading", text: "Recording it" },
      {
        kind: "steps",
        items: [
          "Open the Enrolment tab and choose Change.",
          "Enter Date enrolled.",
          "Choose the Gazette option: Publish in The Gazette, Do Not Publish in The Gazette, or Customise publication in The Gazette. For customise, tick the details to publish. The Master's direction is shown on this tab: read it first.",
          "Save. The case reads Enroled."
        ]
      },
      {
        kind: "callout",
        variant: "warning",
        text: "Date notice sent to Gazette is recorded when a Team leader or Delivery Manager sends the batch. Do not record it yourself, or the application will not be offered for the next batch."
      }
    ]
  },
  {
    slug: "notes-and-communications",
    title: "Notes and communications",
    summary: "Record every contact with the applicant in the case notes, and save an email to the application when you need it.",
    audience: "staff",
    contexts: ["case-notes", "case-documents"],
    order: 10,
    blocks: [
      {
        kind: "paragraph",
        text: "Record every contact with the applicant in the case notes: what was said, the date, and who by. Put any email the applicant sends in as a note, as incoming email does not reach the service by itself."
      },
      {
        kind: "paragraph",
        text: "Notes can be up to 2,000 characters. Do not put information you do not need about people other than the applicant."
      },
      { kind: "heading", text: "Saving an email to the application" },
      {
        kind: "paragraph",
        text: "When you need the email itself on the application, not only what it said, save it as a PDF from your email program and upload the PDF on the Documents tab. Choose Other Supporting Document as the document type, and still add a note."
      },
      {
        kind: "list",
        items: [
          "The service does not accept email files (.msg or .eml), so upload the PDF, not the email.",
          "Attachments are not saved in the PDF. Save any attachment you need as its own file and upload it separately.",
          "A PDF is checked like any other upload, so it can be refused if it is password-protected or contains attached files."
        ]
      }
    ]
  }
];
