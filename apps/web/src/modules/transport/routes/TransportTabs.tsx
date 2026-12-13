import { Link } from '@tanstack/react-router';
import { cn } from '@usms/ui';

/** Routes | Riders. */
export function TransportTabs() {
  const tabs = [
    ['/transport', 'Routes and vehicles'],
    ['/transport/riders', 'Riders'],
  ] as const;
  return (
    <nav aria-label="Transport" className="flex gap-1 border-b border-border">
      {tabs.map(([to, label]) => (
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
