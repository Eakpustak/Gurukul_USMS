/** Permission keys of visitors, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Visitors (docs/modules/visitors.md). */
export const VISITORS_PERMISSIONS = {
  /** See the visitor register (principal, office, gate security). */
  read: 'visitors:visit:read',
  /** Check visitors in and out and correct their details (principal, office, gate security). */
  record: 'visitors:visit:record',
  /** See who may collect a child (principal, office, gate security). */
  pickupRead: 'visitors:pickup:read',
  /** Add and remove people on a child's pickup list (principal, office). */
  pickupManage: 'visitors:pickup:manage',
  /** See gate passes (principal, office, gate security). */
  passRead: 'visitors:pass:read',
  /** Ask for a gate pass, hand the child over, cancel (principal, office, gate security). */
  passRequest: 'visitors:pass:request',
  /** Approve or refuse gate passes, or issue them directly (principal, office). */
  passApprove: 'visitors:pass:approve',
} as const;
