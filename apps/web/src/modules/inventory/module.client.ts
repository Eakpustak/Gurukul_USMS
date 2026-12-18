import { INVENTORY_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

// Everyone who sees the store also sees assets, so asset read opens the module;
// the Store page sends asset-only users (office) on to Assets.
export default defineClientModule({
  key: 'inventory',
  nav: [{ label: 'Inventory', icon: 'package', to: '/inventory', permission: P.assetRead }],
  routes: [
    {
      path: '/inventory',
      title: 'Inventory',
      permission: P.assetRead,
      component: () => import('./routes/StorePage'),
    },
    {
      path: '/inventory/write-offs',
      title: 'Write-offs',
      permission: P.stockRead,
      component: () => import('./routes/WriteOffsPage'),
    },
    {
      path: '/inventory/assets',
      title: 'Assets',
      permission: P.assetRead,
      component: () => import('./routes/AssetsPage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'inventory.store',
      label: 'Inventory store stock',
      to: '/inventory',
      permission: P.stockRead,
    },
    {
      id: 'inventory.assets',
      label: 'Asset register',
      to: '/inventory/assets',
      permission: P.assetRead,
    },
  ],
});
