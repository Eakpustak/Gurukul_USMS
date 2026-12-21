/** Permission keys of admissions, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Admissions (docs/modules/admissions.md). */
export const ADMISSIONS_PERMISSIONS = {
  /** See the admissions register (principal, office). */
  read: 'admissions:application:read',
  /** Record enquiries and applications, edit them and move them between stages. */
  write: 'admissions:application:write',
  /** Set seats and the test stage per class, and offer beyond the seats (principal). */
  seats: 'admissions:seats:manage',
  /** Turn the public online form on or off and set its year, intro and consent text (principal). */
  form: 'admissions:form:manage',
} as const;
