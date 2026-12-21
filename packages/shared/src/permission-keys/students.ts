/** Permission keys of students, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const STUDENTS_PERMISSIONS = {
  studentRead: 'students:student:read',
  studentManage: 'students:student:manage',
  correctionCreate: 'students:correction:create',
  correctionReview: 'students:correction:review',
  /** Turn the parent app on or off for a guardian (office). */
  guardianAccess: 'students:guardian:access',
  /** Parents: see the children linked to them. */
  childRead: 'students:child:read',
} as const;
