/** Permission keys of staff-attendance, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Staff attendance (Phase 8, docs/modules/staff-attendance.md; rules decided 2026-12-18 in §13). */
export const STAFF_ATTENDANCE_PERMISSIONS = {
  read: 'staff-attendance:register:read',
  mark: 'staff-attendance:register:mark',
} as const;
