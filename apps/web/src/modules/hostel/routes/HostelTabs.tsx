import { Link } from '@tanstack/react-router';
import { HOSTEL_PERMISSIONS as P } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** Rooms | Boarders | Roll-call | Outings, as the user may see them. */
export function HostelTabs() {
  const callRead = useCan(P.rollCallRead);
  const callTake = useCan(P.rollCallTake);
  const tabs = [
    ['/hostel', 'Rooms', useCan(P.setupRead)],
    ['/hostel/boarders', 'Boarders', useCan(P.stayRead)],
    ['/hostel/roll-call', 'Roll-call', callRead || callTake],
    ['/hostel/outings', 'Outings', useCan(P.outingRead)],
  ] as const;
  return (
    <nav aria-label="Hostel" className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs
        .filter((t) => t[2])
        .map(([to, label]) => (
          <Link
            key={to}
            to={to as never}
            activeOptions={{ exact: true, includeSearch: false }}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted transition-colors hover:text-text"
            activeProps={{ className: cn('!border-brand font-medium !text-text') }}
          >
            {label}
          </Link>
        ))}
    </nav>
  );
}
