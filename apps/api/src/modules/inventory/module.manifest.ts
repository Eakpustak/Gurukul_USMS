import { defineModule } from '@usms/module-kit';
import { INVENTORY_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { inventoryRoutes } from './routes/inventory.routes.js';

export default defineModule<PlatformContext>({
  key: 'inventory',
  name: 'Inventory',
  description: 'The school store (stock in, issues, counts, write-offs) and the asset register.',
  version: '0.3.0',
  group: 'campus',
  icon: 'package',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.rbac', 'core.notifications'],
  pages: 3,
  permissions: [
    { key: P.stockRead, description: 'See store items, stock and movements' },
    { key: P.stockManage, description: 'Add items, take stock in, issue, count stock' },
    { key: P.writeOffApprove, description: 'Approve write-offs and asset disposals' },
    { key: P.assetRead, description: 'See the asset register' },
    { key: P.assetManage, description: 'Add and change assets, ask to dispose of them' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/inventory/items' } },
  routes: inventoryRoutes,
});
