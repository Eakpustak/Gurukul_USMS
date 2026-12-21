/** Permission keys of library, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Library: digital resources (docs/modules/library.md). */
export const LIBRARY_PERMISSIONS = {
  /** See published material (and drafts you may manage). */
  read: 'library:resource:read',
  /** Add, change, publish, archive (teachers: own sections and subjects). */
  manage: 'library:resource:manage',
  /** A parent's view of their child's class material. */
  childRead: 'library:child:read',
} as const;
