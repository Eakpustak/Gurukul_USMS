// Public API of fees — the ONLY file other modules may import (MODULES.md §5).
import type { AuditRequestMeta, PlatformContext } from '../../platform/context.js';
import { paymentsService } from './services/payments.service.js';

/**
 * Take an admission form fee at the counter (admissions.md §13 (28)–(29)): a receipt from the
 * application's year series, in the collector's day book; no student, no ledger. 409 when the
 * application's form fee is already paid or the collector's day is closed.
 */
export function takeFormFee(
  ctx: PlatformContext,
  input: {
    applicationId: string;
    yearId: string;
    amountPaise: number;
    mode: 'cash' | 'upi' | 'card';
    reference: string | null;
    /** Who paid (the parent). */
    receivedFrom: string;
    /** What for, printed on the receipt: no child's name (it outlives erasure). */
    forText: string;
    idempotencyKey: string;
  },
  meta: AuditRequestMeta,
) {
  return paymentsService(ctx).collectFormFee(input, meta);
}

/** Paid admission form fees of these applications, by application id. */
export function formFeeReceipts(ctx: PlatformContext, applicationIds: string[]) {
  return paymentsService(ctx).formFeesOf(applicationIds);
}
