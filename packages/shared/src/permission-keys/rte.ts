/** Permission keys of rte, apart from its schemas so the app shell can read them without Zod (UX-022). */
/** RTE & scholarships (docs/modules/rte.md). */
export const RTE_PERMISSIONS = {
  /** See the RTE register (principal, office, accountant). */
  read: 'rte:student:read',
  /** Mark / end RTE and ask for the RTE concession (principal, office). */
  manage: 'rte:student:manage',
  /** Choose the fee heads RTE covers and the state's rate per child (principal). */
  settings: 'rte:settings:manage',
  /** See reimbursement claims (principal, office, accountant). */
  claimRead: 'rte:claim:read',
  /** Prepare and send claims, record the state's payments (principal, office, accountant). */
  claimManage: 'rte:claim:manage',
  /** Close a claim short of what was claimed (principal). */
  claimClose: 'rte:claim:close',
  /** See scholarships (principal, office, accountant). */
  scholarshipRead: 'rte:scholarship:read',
  /** Add schemes and scholarships and move them on (principal, office). */
  scholarshipManage: 'rte:scholarship:manage',
  /** Record a scholarship's money as received (principal, office, accountant). */
  scholarshipReceive: 'rte:scholarship:receive',
} as const;
