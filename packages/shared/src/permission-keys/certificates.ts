/** Permission keys of certificates, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Certificates (docs/modules/certificates.md). */
export const CERTIFICATES_PERMISSIONS = {
  /** See the register of certificates (principal, office). */
  read: 'certificates:certificate:read',
  /** Prepare a certificate for the principal (principal, office). */
  request: 'certificates:certificate:request',
  /** Issue, decline and cancel certificates (principal). */
  approve: 'certificates:certificate:approve',
} as const;
