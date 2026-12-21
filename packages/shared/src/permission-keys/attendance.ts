/** Permission keys of attendance, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const ATTENDANCE_PERMISSIONS = {
  read: 'attendance:session:read',
  /** Take or change today's attendance. */
  mark: 'attendance:session:mark',
  /** Change a past day — reason required, audited. */
  amend: 'attendance:session:amend',
  /** A parent's view of their own children's attendance (scope own-children). */
  childRead: 'attendance:child:read',
  /** A parent asks for leave for their own child. */
  leaveRequest: 'attendance:leave:request',
  /** Approve or reject leave requests (own-class: own sections). */
  leaveReview: 'attendance:leave:review',
  /** Ask the office to change a past, already marked day (own-class: own sections). */
  correctionRequest: 'attendance:correction:request',
} as const;
