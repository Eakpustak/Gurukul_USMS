/** Permission keys of health, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Health (docs/modules/health.md). */
export const HEALTH_PERMISSIONS = {
  /** See a child's whole health profile; every view is audited (school nurse, principal). */
  profileRead: 'health:profile:read',
  /** Change a child's health profile (school nurse, principal). */
  profileManage: 'health:profile:manage',
  /** See health alerts and emergency steps (nurse, principal, office; teachers own class). */
  alertRead: 'health:alert:read',
  /** See and decide parents' suggested changes (school nurse, principal). */
  suggestionReview: 'health:suggestion:review',
  /** Parents: see their child's health card, without the nurse's notes (own children). */
  childRead: 'health:child:read',
  /** Parents: suggest changes to their child's health record (own children). */
  suggestionCreate: 'health:suggestion:create',
  /** See the sick-room register (school nurse, principal). */
  visitRead: 'health:visit:read',
  /** Record sick-room visits (school nurse, principal). */
  visitRecord: 'health:visit:record',
} as const;
