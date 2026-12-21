/** Permission keys of communication, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const COMMUNICATION_PERMISSIONS = {
  /** See notices addressed to you. */
  noticeRead: 'communication:notice:read',
  /** Write, publish and archive notices; see read receipts. */
  noticeManage: 'communication:notice:manage',
  /** Send SMS / email messages to parents; keep SMS templates; see the delivery log. */
  messageSend: 'communication:message:send',
} as const;
