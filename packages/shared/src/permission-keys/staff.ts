/** Permission keys of staff, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const STAFF_PERMISSIONS = {
  staffRead: 'staff:staff:read',
  staffManage: 'staff:staff:manage',
  /** Create/disable logins and choose their roles — sensitive. */
  accessManage: 'staff:access:manage',
} as const;
