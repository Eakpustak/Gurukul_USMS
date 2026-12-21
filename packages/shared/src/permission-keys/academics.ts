/** Permission keys of academics, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const ACADEMICS_PERMISSIONS = {
  classRead: 'academics:class:read',
  classManage: 'academics:class:manage',
} as const;
