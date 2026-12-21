/** Permission keys of diary, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Class diary (docs/modules/diary.md). */
export const DIARY_PERMISSIONS = {
  /** See a section's diary (teachers: sections they teach or are class teacher of). */
  read: 'diary:entry:read',
  /** Write diary lines (teachers: own subject in own sections; class teacher: any line in own section). */
  write: 'diary:entry:write',
  /** Publish a day's page to parents (teachers: class teacher of the section). */
  publish: 'diary:entry:publish',
  /** A parent's view of their child's class diary. */
  childRead: 'diary:entry:child-read',
  /** A parent confirms "Seen" on a page that asks for it (slice 2). */
  acknowledge: 'diary:entry:acknowledge',
} as const;
