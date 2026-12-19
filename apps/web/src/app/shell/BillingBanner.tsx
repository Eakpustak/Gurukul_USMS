import { TriangleAlert } from 'lucide-react';
import { formatPaise, type BillingNotice } from '@usms/shared';
import { cn } from '@usms/ui';
import { useBootstrap } from '../../lib/bootstrap';

const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const fmt = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

function line(i: BillingNotice['invoices'][number]) {
  const owed = `EakPustak invoice ${i.number}: ${formatPaise(i.balancePaise)} to pay`;
  if (i.kind === 'messaging')
    return i.overdue
      ? `${owed}, due ${fmt(i.payBy)}. SMS and email on EakPustak's account are paused until it is paid.`
      : `${owed} by ${fmt(i.payBy)}. After that, SMS and email on EakPustak's account are paused.`;
  return i.overdue
    ? `${owed}, due ${fmt(i.payBy)}. The modules it covers are view only until it is paid in full.`
    : `${owed} by ${fmt(i.payBy)}. After that, the modules it covers are view only until it is paid.`;
}

/** For whoever manages modules: unpaid EakPustak invoices near or past their last day. */
export function BillingBanner() {
  const { data } = useBootstrap();
  const invoices = data?.billing?.invoices;
  if (!invoices?.length) return null;
  const overdue = invoices.some((i) => i.overdue);
  return (
    <div
      role="status"
      className={cn(
        'mb-6 flex items-start gap-3 rounded-[var(--radius-card)] border p-4 text-sm print:hidden',
        overdue ? 'border-danger/30 bg-danger/10' : 'border-warning/30 bg-warning/10',
      )}
    >
      <TriangleAlert
        className={cn('mt-0.5 size-4 shrink-0', overdue ? 'text-danger' : 'text-warning')}
        aria-hidden
      />
      <ul className="flex flex-col gap-1">
        {invoices.map((i) => (
          <li key={i.number}>{line(i)}</li>
        ))}
      </ul>
    </div>
  );
}
