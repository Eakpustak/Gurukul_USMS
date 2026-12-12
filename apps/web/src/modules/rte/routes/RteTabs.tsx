import { Link } from '@tanstack/react-router';
import { RTE_PERMISSIONS } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** RTE students | Reimbursement, for whoever may see both. */
export function RteTabs() {
  const claims = useCan(RTE_PERMISSIONS.claimRead);
  const students = useCan(RTE_PERMISSIONS.read);
  if (!claims || !students) return null;
  return (
    <nav aria-label="RTE" className="flex gap-1 border-b border-border">
      {(
        [
          ['/rte', 'RTE students'],
          ['/rte/claims', 'Reimbursement'],
        ] as const
      ).map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-text"
          activeProps={{ className: cn('!border-brand font-medium !text-text') }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
