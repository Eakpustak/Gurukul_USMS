/** Permission keys of leave, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Staff leave (docs/modules/leave.md). */
export const STAFF_LEAVE_PERMISSIONS = {
  /** See leave requests and balances (staff: their own). */
  read: 'leave:request:read',
  /** Ask for leave (staff: for themselves; office: for anyone). */
  apply: 'leave:request:apply',
  /** Approve or decline leave, cancel approved leave (principal). */
  approve: 'leave:request:approve',
  /** Set up the school's leave types and yearly days. */
  typeManage: 'leave:type:manage',
} as const;
