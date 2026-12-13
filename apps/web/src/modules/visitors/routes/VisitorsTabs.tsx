import { Link } from '@tanstack/react-router';
import { VISITORS_PERMISSIONS } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** Register | Gate passes | Pickup lists. */
export function VisitorsTabs() {
  const register = useCan(VISITORS_PERMISSIONS.read);
  const pickup = useCan(VISITORS_PERMISSIONS.pickupRead);
  const passes = useCan(VISITORS_PERMISSIONS.passRead);
  const tabs = [
    ...(register ? [['/visitors', 'Visitor register'] as const] : []),
    ...(passes ? [['/visitors/passes', 'Gate passes'] as const] : []),
    ...(pickup ? [['/visitors/pickup', 'Pickup lists'] as const] : []),
  ];
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Visitors" className="flex gap-1 border-b border-border">
      {tabs.map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-text"
          activeProps={{ className: cn('!border-brand font-medium !text-text') }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
