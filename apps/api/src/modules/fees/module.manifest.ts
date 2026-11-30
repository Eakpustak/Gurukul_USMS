import { defineModule } from '@usms/module-kit';
import { FEES_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { feesRoutes } from './routes/fees.routes.js';

export default defineModule<PlatformContext>({
  key: 'fees',
  name: 'Fees & Payments',
  description:
    'Fee heads, class fee structures and installment plans; collection, receipts and dues follow.',
  version: '0.2.0',
  group: 'money',
  icon: 'wallet',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: FEES_PERMISSIONS.structureRead, description: 'See fee heads and class fee structures' },
    {
      key: FEES_PERMISSIONS.structureWrite,
      description: 'Add and change fee heads and class fee structures',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/fees/heads' } },
  routes: feesRoutes,
});
