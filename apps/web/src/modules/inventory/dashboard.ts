import { INVENTORY_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { inventoryKey } from './api';

const items = () => unwrap(api.GET('/api/v1/inventory/items', { params: { query: {} } }));
const assets = () => unwrap(api.GET('/api/v1/inventory/assets', { params: { query: {} } }));

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 55,
      permission: P.writeOffApprove,
      queryKey: [...inventoryKey, 'items', '', false],
      load: items,
      rows: (d) => [
        {
          count: d.counts.pending,
          label:
            d.counts.pending === 1 ? 'store write-off to approve' : 'store write-offs to approve',
          to: '/inventory',
        },
      ],
    }),
    waitingFor({
      order: 56,
      permission: P.writeOffApprove,
      queryKey: [...inventoryKey, 'assets', 'counts'],
      load: assets,
      rows: (d) => [
        {
          count: d.counts.pending,
          label:
            d.counts.pending === 1 ? 'asset disposal to approve' : 'asset disposals to approve',
          to: '/inventory/assets',
        },
      ],
    }),
    waitingFor({
      order: 57,
      permission: P.stockManage,
      desk: true,
      queryKey: [...inventoryKey, 'items', '', false],
      load: items,
      rows: (d) => [
        {
          count: d.counts.low,
          label: d.counts.low === 1 ? 'item running low' : 'items running low',
          to: '/inventory',
        },
      ],
    }),
  ],
  numbers: [
    dashboardNumber({
      id: 'inventory.items',
      order: 70,
      title: 'Store items',
      icon: 'package',
      permission: P.stockManage,
      desk: true,
      to: '/inventory',
      queryKey: [...inventoryKey, 'items', '', false],
      load: items,
      show: (d) => ({
        value: d.counts.items,
        hint: d.counts.low ? `${d.counts.low} running low` : 'none running low',
      }),
    }),
    dashboardNumber({
      id: 'inventory.assets',
      order: 71,
      title: 'Assets in use',
      icon: 'blocks',
      permission: P.assetManage,
      desk: true,
      to: '/inventory/assets',
      queryKey: [...inventoryKey, 'assets', 'counts'],
      load: assets,
      show: (d) => ({
        value: d.counts.inUse,
        hint: d.counts.pending
          ? `${d.counts.pending} waiting to be disposed of`
          : 'on the asset register',
      }),
    }),
  ],
};
