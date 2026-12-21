/** Permission keys of fees, apart from its schemas so the app shell can read them without Zod (UX-022). */
export const FEES_PERMISSIONS = {
  /** See fee heads and class fee structures. */
  structureRead: 'fees:structure:read',
  /** Add and change fee heads and class fee structures. */
  structureWrite: 'fees:structure:write',
  /** See concessions and a student's fees after concessions. */
  concessionRead: 'fees:concession:read',
  /** Add concessions and cancel them. */
  concessionWrite: 'fees:concession:write',
  /** Approve or decline concessions; set the school's concession rules. */
  concessionApprove: 'fees:concession:approve',
  /** See raised dues and a student's fee ledger. */
  duesRead: 'fees:dues:read',
  /** Raise an installment's dues for students. */
  duesRaise: 'fees:dues:raise',
  /** Take payments at the counter; clear or mark cheques bounced. */
  paymentCollect: 'fees:payment:collect',
  /** Cancel an issued receipt (with a reason). */
  receiptCancel: 'fees:receipt:cancel',
  /** See every collector's day book. */
  cashbookRead: 'fees:cashbook:read',
  /** Close your own day: count the cash; record handovers and bank deposits. */
  cashbookClose: 'fees:cashbook:close',
  /** Approve a close with a cash difference; reopen a closed day (reason required). */
  cashbookReopen: 'fees:cashbook:reopen',
  /** Waive all or part of a student's late fine (reason required). */
  fineWaive: 'fees:fine:waive',
  /** A parent's view of their own children's fees and receipts (scope own-children). */
  childRead: 'fees:child:read',
  /** Collection reports and the defaulters list. */
  reportRead: 'fees:report:read',
  /** Send fee reminders to parents (from the defaulters list). */
  reminderSend: 'fees:reminder:send',
  /** Ask for a one-off charge, a reduction of a raised due or a credit refund (reason required). */
  adjustmentWrite: 'fees:adjustment:write',
  /** Approve or decline charges, reductions and credit refunds (not your own). */
  adjustmentApprove: 'fees:adjustment:approve',
  /** See the bank reconciliation: statements, matches, what is unmatched (slice 17). */
  reconciliationRead: 'fees:reconciliation:read',
  /** Upload bank statements; match, unmatch and explain lines and receipts. */
  reconciliationResolve: 'fees:reconciliation:resolve',
  /** Parents: pay their own children's fees online (scope own-children). */
  childPay: 'fees:child:pay',
  /** Set the school's payment gateway, its keys and the online convenience fee. */
  gatewayManage: 'fees:gateway:manage',
} as const;
