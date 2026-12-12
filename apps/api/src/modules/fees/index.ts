// Public API of fees — the ONLY file other modules may import (MODULES.md §5).
import type { AuditRequestMeta, PlatformContext } from '../../platform/context.js';
import type { OnlineConfirm } from '@usms/shared';
import { onlineService, type Origins } from './services/online.service.js';
import { paymentsService } from './services/payments.service.js';

export { FORM_FEE_PAID } from './services/online.service.js';
/** Fees owed by a leaving date, for a Transfer Certificate (certificates.md §13 (13)). */
export { transferDues } from './services/transfer.js';
/** What a student paid in a period, by fee head (a fee certificate, certificates.md §13 (21)). */
export { feesPaid, type FeesPaid } from './services/fees-paid.js';
export type { Origins } from './services/online.service.js';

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

/**
 * Whether the school takes admission form fees online now (`fees.online_payments` on and a
 * ready gateway), with its convenience fee rule; null otherwise (admissions.md §13 (36)–(37)).
 */
export function formFeeOnline(ctx: PlatformContext) {
  return onlineService(ctx).formFeeLive();
}

/**
 * Open (or reopen) the gateway order for an application's form fee; `applicationId` is the id
 * the application will get. Once paid, fees issues the receipt and publishes `FORM_FEE_PAID`.
 */
export function startFormFeeOrder(
  ctx: PlatformContext,
  f: {
    applicationId: string;
    yearId: string;
    amountPaise: number;
    forText: string;
    receivedFrom: string;
    phone: string;
  },
  origins: Origins,
  returnPath: string,
) {
  return onlineService(ctx).startFormFee(f, origins, returnPath);
}

/** After the parent's checkout: verify with the gateway (receipt once captured). */
export function confirmFormFeeOrder(
  ctx: PlatformContext,
  applicationId: string,
  body: OnlineConfirm,
  meta: AuditRequestMeta,
) {
  return onlineService(ctx).confirmFormFee(applicationId, body, meta);
}

/** Where an application's form fee order stands (null: none). */
export function formFeeOrderStatus(ctx: PlatformContext, applicationId: string) {
  return onlineService(ctx).formFeeStatus(applicationId);
}
