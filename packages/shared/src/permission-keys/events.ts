/** Permission keys of events, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const EVENTS_PERMISSIONS = {
  /** See the school's events (parents: those for everyone). */
  read: 'events:event:read',
  /** Add, change and remove events. */
  manage: 'events:event:manage',
} as const;
