import { buildCaseList, buildPaging, can, findGazetteReadyCases, MANAGE_PROCESS_CONFIG, parsePage } from "@hmcts/deed-poll";
import type { Request, Response } from "express";
import { callerFromRequest, userFromRequest } from "../../../auth/current-user.js";

const LIST_PATH = "/deed-polls/gazette";
const en = {
  title: "Applications ready for the Gazette",
  heading: "Applications ready for the Gazette",
  intro: "Applications enrolled longest ago are first. Open an application to view its details.",
  back: "All applications",
  requests: "Gazette requests",
  reservations: "Some applications may already be reserved by a Gazette request. Check existing requests before starting another send.",
  history: "Send history",
  startReview: "Review and select applications",
  settings: "Gazette recipient",
  reference: "Reference",
  privacy: "Privacy",
  forename: "New forename",
  surname: "New surname",
  received: "Received",
  publicationChanges: "Master directed changes",
  customisedPublication: "Customised publication",
  empty: "There are no applications ready for the Gazette.",
  emptyPage: "There are no applications on this page.",
  firstPage: "Go to the first page",
  pagingLabel: "Pages of applications",
  pagingSummaryFor: (first: number, last: number, total: number) => `${first} to ${last} of ${total} applications`
};
const cy = {
  title: "Ceisiadau sy’n barod ar gyfer y Gazette",
  heading: "Ceisiadau sy’n barod ar gyfer y Gazette",
  intro: "Mae’r ceisiadau a gofrestrwyd gynharaf yn gyntaf. Agorwch gais i weld ei fanylion.",
  back: "Pob cais",
  requests: "Ceisiadau Gazette",
  reservations: "Gall rhai ceisiadau fod wedi’u cadw gan gais Gazette eisoes. Gwiriwch y ceisiadau presennol cyn dechrau anfon eto.",
  history: "Hanes anfon",
  startReview: "Adolygu a dewis ceisiadau",
  settings: "Derbynnydd y Gazette",
  reference: "Cyfeirnod",
  privacy: "Preifatrwydd",
  forename: "Enw cyntaf newydd",
  surname: "Cyfenw newydd",
  received: "Derbyniwyd",
  publicationChanges: "Master directed changes",
  customisedPublication: "Customised publication",
  empty: "Nid oes ceisiadau sy’n barod ar gyfer y Gazette.",
  emptyPage: "Nid oes ceisiadau ar y dudalen hon.",
  firstPage: "Ewch i’r dudalen gyntaf",
  pagingLabel: "Tudalennau ceisiadau",
  pagingSummaryFor: (first: number, last: number, total: number) => `${first} i ${last} o ${total} o geisiadau`
};

// The area gate in app.ts owns access. Only paging travels: API owns membership and order.
export const GET = async (req: Request, res: Response) => {
  const content = res.locals.locale === "cy" ? cy : en;
  const results = await findGazetteReadyCases({ page: parsePage(req.query.page) }, callerFromRequest(req));
  const paging = buildPaging(results, (page) => `${LIST_PATH}?page=${page}`);

  res.render("deed-polls/gazette/index", {
    en,
    cy,
    cases: buildCaseList(results.cases),
    // A Team leader sends batches but the recipient is the Delivery Manager's setting, behind MANAGE_PROCESS_CONFIG.
    showRecipientSettings: can(userFromRequest(req), MANAGE_PROCESS_CONFIG),
    paging,
    isBeyondEnd: results.total > 0 && results.page > results.totalPages,
    pagingSummary: paging.first === 0 ? "" : content.pagingSummaryFor(paging.first, paging.last, paging.total)
  });
};
