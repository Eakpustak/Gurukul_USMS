import { INVENTORY_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

/** Store | Write-offs | Assets, as the user may see them. */
export function InventoryTabs() {
  const tabs = [
    ['/inventory', 'Store', useCan(P.stockRead)],
    ['/inventory/write-offs', 'Write-offs', useCan(P.stockRead)],
    ['/inventory/assets', 'Assets', useCan(P.assetRead)],
  ] as const;
  return <PageTabs label="Inventory" tabs={tabs} />;
}
