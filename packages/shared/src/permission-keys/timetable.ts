/** Permission keys of timetable, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const TIMETABLE_PERMISSIONS = {
  /** See the bell schedules. */
  bellRead: 'timetable:bell:read',
  /** Add, change and remove bell schedules. */
  bellManage: 'timetable:bell:manage',
  /** See any section's weekly grid. */
  gridRead: 'timetable:grid:read',
  /** Build the weekly grid; draft, publish and remove timetable versions. */
  gridManage: 'timetable:grid:manage',
  /** Assign substitutes for an absent teacher's periods; daily list and monthly report. */
  coverManage: 'timetable:cover:manage',
} as const;
