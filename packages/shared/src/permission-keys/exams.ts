/** Permission keys of exams, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const EXAMS_PERMISSIONS = {
  /** See exams and date sheets. */
  examRead: 'exams:exam:read',
  /** Add, change and remove exams and date sheets. */
  examManage: 'exams:exam:manage',
  /** Put a paper on a day the school is closed, with a reason (principal). */
  closedDayOverride: 'exams:datesheet:override',
  /** Enter marks: own-class = the subjects and sections the teacher teaches (exams.md §13). */
  marksEnter: 'exams:marks:enter',
  /** Check submitted marks: own-class = sections the user is class teacher of. */
  marksCheck: 'exams:marks:check',
  /** Lock checked marks, send them back, unlock locked ones (principal). */
  marksLock: 'exams:marks:lock',
  /** See computed results: own-class = sections the user is class teacher of. */
  resultsRead: 'exams:results:read',
  /** Publish a result for a class once its marks are locked, unpublish with a reason. */
  resultsPublish: 'exams:results:publish',
  /** Parents: their own children's published results (scope own-children). */
  childRead: 'exams:child:read',
  /** Report card PDFs of published classes: own-class = sections the user is class teacher of. */
  reportCardPrint: 'exams:reportcard:print',
  /** Print hall tickets for an exam (own-class = sections the user is class teacher of). */
  hallTicketPrint: 'exams:hallticket:print',
  /** What goes on the school's report card (attendance, remarks, rank, signature, logo). */
  reportCardManage: 'exams:reportcard:manage',
  /**
   * Class teacher remarks and co-scholastic grades for the card: own-class = sections the user
   * is class teacher of.
   */
  remarksWrite: 'exams:remarks:write',
} as const;
