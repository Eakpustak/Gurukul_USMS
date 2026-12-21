/** Permission keys of transport, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** Transport (docs/modules/transport.md). */
export const TRANSPORT_PERMISSIONS = {
  /** See routes, stops, vehicles and fares (principal, office, accountant, transport in-charge). */
  read: 'transport:route:read',
  /** Keep routes, stops and vehicles (principal, office, transport in-charge). */
  manage: 'transport:route:manage',
  /** Choose the fare rule and set fares (principal, accountant). */
  fares: 'transport:fare:manage',
  /** Add a student beyond the vehicle's seats, with a reason (principal). */
  seats: 'transport:seats:override',
  /** A parent sees their own child's route, stop, times, vehicle and attendant (own-children). */
  childRead: 'transport:child:read',
} as const;
