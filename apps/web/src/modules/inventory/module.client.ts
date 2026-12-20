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
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'inventory.store',
      label: 'Inventory store stock',
      to: '/inventory',
      permission: P.stockRead,
      quick: {
        order: 40,
        label: 'Store stock',
        icon: 'package',
        desk: true,
        permission: P.stockManage,
      },
    },
    {
      id: 'inventory.assets',
      label: 'Asset register',
      to: '/inventory/assets',
      permission: P.assetRead,
      quick: {
        order: 42,
        label: 'Asset register',
        icon: 'blocks',
        desk: true,
        permission: P.assetManage,
      },
    },
  ],
});
