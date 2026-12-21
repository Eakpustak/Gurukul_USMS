/** Permission keys of reports, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Reports (Phase 8, docs/modules/reports.md; rules decided 2026-12-18 in §13). */
export const REPORTS_PERMISSIONS = {
  finance: 'reports:finance:read',
} as const;
