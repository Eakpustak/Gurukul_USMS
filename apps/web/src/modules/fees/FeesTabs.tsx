import { FEES_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../lib/bootstrap';
import { PageTabs } from '../../lib/PageTabs';

/** Every day's money: the pages under **Fee counter** in the menu. */
export function CounterTabs() {
  const reads = useCan(P.cashbookRead);
  const closes = useCan(P.cashbookClose);
  const reports = useCan(P.reportRead);
  return (
    <PageTabs
      label="Fee counter"
      tabs={[
        ['/fees/collect', 'Fee counter'],
        ['/fees/cashbook', 'Cashbook', reads || closes],
        ['/fees/adjustments', 'Charges & reductions'],
        ['/fees/refunds', 'Credit refunds'],
        ['/fees/online', 'Online payments', reports],
        ['/fees/reports', 'Reports', reports],
        ['/fees/reconciliation', 'Bank reconciliation', useCan(P.reconciliationRead)],
      ]}
    />
  );
}

/** What the year's fees are: the pages under **Fees** in the menu. */
export function FeeSetupTabs() {
  return (
    <PageTabs
      label="Fees"
      tabs={[
        ['/fees/structure', 'Fee structure', useCan(P.structureRead)],
        ['/fees/installments', 'Installments', useCan(P.structureRead)],
        ['/fees/concessions', 'Concessions', useCan(P.concessionRead)],
        ['/fees/opening-balances', 'Opening balances', useCan(P.duesRead)],
        ['/fees/year-end', 'Year end', useCan(P.duesRaise)],
      ]}
    />
  );
}
