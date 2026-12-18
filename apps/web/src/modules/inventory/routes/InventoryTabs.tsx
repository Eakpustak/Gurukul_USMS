import { Link } from '@tanstack/react-router';
import { INVENTORY_PERMISSIONS as P } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';

/** Store | Write-offs | Assets, as the user may see them. */
export function InventoryTabs() {
  const tabs = [
    ['/inventory', 'Store', useCan(P.stockRead)],
    ['/inventory/write-offs', 'Write-offs', useCan(P.stockRead)],
    ['/inventory/assets', 'Assets', useCan(P.assetRead)],
  ] as const;
  return (
    <nav aria-label="Inventory" className="flex gap-1 overflow-x-auto border-b border-border">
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
