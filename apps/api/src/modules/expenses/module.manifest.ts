import { defineModule } from '@usms/module-kit';
import { EXPENSES_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { expensesRoutes } from './routes/expenses.routes.js';

export default defineModule<PlatformContext>({
  key: 'expenses',
  name: 'Expenses',
  description:
    'School spending with bills: recorded by the accountant, big ones approved by the principal.',
  version: '0.1.0',
  group: 'money',
  icon: 'receipt',
  defaultEnabled: false,
  dependsOn: ['core.settings', 'core.rbac', 'core.files', 'core.notifications'],
  pages: 2,
  permissions: [
    { key: P.read, description: 'See expenses and their bills' },
    { key: P.record, description: 'Record expenses and cancel them with a reason' },
    { key: P.approve, description: 'Approve or decline expenses above the limit' },
    { key: P.categoryManage, description: 'Add and change expense categories' },
    { key: P.settingsManage, description: 'Set the approval limit' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/expenses/setup' } },
  routes: expensesRoutes,
});
