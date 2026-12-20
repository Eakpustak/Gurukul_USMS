import { FEES_PERMISSIONS as P, type FeeDashboard } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard, type WaitingRow } from '../../app/module-kit';
import { feesKey } from './api';

/** What the caller can act on; the API leaves the rest null. */
export function feeWaiting(a: FeeDashboard['attention']): WaitingRow[] {
  const row = (n: number | null, one: string, many: string, to: string) => ({
    count: n ?? 0,
    label: n === 1 ? one : many,
    to,
  });
  return [
    row(a.chequesPending, 'cheque to clear', 'cheques to clear', '/fees/collect?tab=pending'),
    row(
      a.concessionsPending,
      'concession to approve',
      'concessions to approve',
      '/fees/concessions',
    ),
    row(
      a.adjustmentsPending,
      'charge or reduction to approve',
      'charges or reductions to approve',
      '/fees/adjustments',
    ),
    row(
      a.creditRefundsPending,
      'credit refund to approve',
      'credit refunds to approve',
      '/fees/refunds',
    ),
    row(
      a.creditRefundsToPay,
      'credit refund to pay',
      'credit refunds to pay',
      '/fees/refunds?tab=approved',
    ),
    row(
      a.cashDaysAwaiting,
      'cash difference to approve',
      'cash differences to approve',
      '/fees/cashbook',
    ),
    row(a.refundsFailed, 'fee refund failed', 'fee refunds failed', '/fees/collect'),
    row(a.onlineToCheck, 'online payment to check', 'online payments to check', '/fees/online'),
  ];
}

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 40,
      permission: P.reportRead,
      queryKey: [...feesKey, 'dashboard'],
      load: () => unwrap(api.GET('/api/v1/fees/dashboard')),
      rows: (d) => feeWaiting(d.attention),
    }),
  ],
  numbers: [],
};
