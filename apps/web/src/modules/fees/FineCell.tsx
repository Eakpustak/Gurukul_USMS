import { formatPaise, type FeeStudentDues } from '@usms/shared';
import { cn } from '@usms/ui';

type Fine = FeeStudentDues['dues'][number]['fine'];

/** A late fine in a dues table: running (not charged yet), charged and owed, paid or waived. */
export default function FineCell({ fine: f }: { fine: Fine }) {
  if (f.status === 'none') return <span className="text-muted">—</span>;
  if (f.status === 'running')
    return (
      <span className={cn('tabular', f.paise ? 'text-warning' : 'text-muted')}>
        {f.waivedAll ? 'Waived' : formatPaise(f.paise)}
        <span className="block text-xs font-normal text-muted">
          running · {f.daysLate} day{f.daysLate === 1 ? '' : 's'} late
        </span>
      </span>
    );
  return (
    <span className={cn('tabular', f.outstandingPaise ? 'text-warning' : 'text-muted')}>
      {f.outstandingPaise ? formatPaise(f.outstandingPaise) : f.waivedAll ? 'Waived' : 'Paid'}
      <span className="block text-xs font-normal text-muted">
        charged {formatPaise(f.paise)} · {f.daysLate} day{f.daysLate === 1 ? '' : 's'} late
      </span>
    </span>
  );
}
