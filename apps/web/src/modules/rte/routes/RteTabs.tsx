import { Link } from '@tanstack/react-router';
import { RTE_PERMISSIONS } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** RTE students | Reimbursement | Scholarships: the ones the user may see. */
export function RteTabs() {
  const tabs = [
    ['/rte', 'RTE students', useCan(RTE_PERMISSIONS.read)],
    ['/rte/claims', 'Reimbursement', useCan(RTE_PERMISSIONS.claimRead)],
    ['/rte/scholarships', 'Scholarships', useCan(RTE_PERMISSIONS.scholarshipRead)],
  ] as const;
  const shown = tabs.filter(([, , can]) => can);
  if (shown.length < 2) return null;
  return (
    <nav aria-label="RTE" className="flex flex-wrap gap-x-1 border-b border-border">
      {shown.map(([to, label]) => (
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
