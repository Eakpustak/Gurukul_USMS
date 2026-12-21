/** Permission keys of data-tools, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const DATA_TOOLS_PERMISSIONS = {
  importCreate: 'data-tools:import:create',
  importCommit: 'data-tools:import:commit',
  jobRead: 'data-tools:job:read',
} as const;
