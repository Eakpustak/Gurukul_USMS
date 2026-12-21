/** Permission keys of service-book, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Service book (Phase 8, docs/modules/service-book.md; rules decided 2026-12-18 in §13). */
export const SERVICE_BOOK_PERMISSIONS = {
  read: 'service-book:book:read',
  write: 'service-book:entry:write',
  disciplinary: 'service-book:disciplinary:write',
  own: 'service-book:book:own',
} as const;
