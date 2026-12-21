/** Permission keys of privacy, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Privacy: notice, consents and requests (docs/modules/privacy.md). */
export const PRIVACY_PERMISSIONS = {
  /** See the notice and every child's consents (principal, office). */
  read: 'privacy:consent:read',
  /** Record a signed paper form (principal, office). */
  record: 'privacy:consent:record',
  /** Write and publish the privacy notice (principal). */
  notice: 'privacy:notice:publish',
  /** Write down a parent's privacy request (principal, office). */
  request: 'privacy:request:create',
  /** Approve or decline requests, open a child's data copy, erase (principal). */
  decide: 'privacy:request:decide',
  /** A parent reads the notice and answers for their own child (own-children). */
  childConsent: 'privacy:child:consent',
} as const;
