/** Permission keys of hostel, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Hostel (docs/modules/hostel.md): rooms and beds, stays, night roll-call, outings. */
export const HOSTEL_PERMISSIONS = {
  /** See blocks, rooms, beds and room types. */
  setupRead: 'hostel:setup:read',
  /** Add and change blocks, rooms, beds and room types. */
  setupManage: 'hostel:setup:manage',
  /** Set each room type's monthly fee (§13 (2)). */
  feeManage: 'hostel:fee:manage',
  /** Who sleeps where. */
  stayRead: 'hostel:stay:read',
  /** Give, move and end beds. */
  stayManage: 'hostel:stay:manage',
  /** See night roll-calls. */
  rollCallRead: 'hostel:rollcall:read',
  /** Take the night roll-call (§13 (4)). */
  rollCallTake: 'hostel:rollcall:take',
  /** Told when a boarder is missing at the night roll-call (principal). */
  rollCallAlert: 'hostel:rollcall:alert',
  /** See outings. */
  outingRead: 'hostel:outing:read',
  /** Enter outings for a boarder and approve or refuse them (§13 (5)). */
  outingApprove: 'hostel:outing:approve',
  /** Hand a boarder over at the gate and note the return (§13 (6)). */
  outingGate: 'hostel:outing:gate',
  /** Parents: their child's room and outings (own children). */
  childRead: 'hostel:child:read',
  /** Parents: ask for an outing or home visit (own children). */
  outingRequest: 'hostel:outing:request',
} as const;
