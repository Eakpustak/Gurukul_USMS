/** Permission keys of homework, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Homework (docs/modules/homework.md). */
export const HOMEWORK_PERMISSIONS = {
  /** See homework (teachers: their own sections). */
  read: 'homework:homework:read',
  /** Set, change and remove homework (teachers: own subject in own sections; class teacher: own section). */
  manage: 'homework:homework:manage',
  /** A parent's view of their child's homework. */
  childRead: 'homework:homework:child-read',
  /** A parent hands in their child's homework (slice 2). */
  handIn: 'homework:hand-in:submit',
} as const;
