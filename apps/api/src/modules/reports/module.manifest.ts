import { defineModule } from '@usms/module-kit';
import { REPORTS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { reportsRoutes } from './routes/reports.routes.js';

export default defineModule<PlatformContext>({
  key: 'reports',
  name: 'Reports',
  description: 'Income vs expense by month from fees, expenses and payroll, with saved reports.',
  version: '0.1.0',
  group: 'insight',
  icon: 'chart-column',
  defaultEnabled: false,
  dependsOn: ['core.settings', 'core.rbac'],
  optionalWith: ['fees', 'expenses', 'payroll'],
  pages: 1,
  permissions: [{ key: P.finance, description: 'See income vs expense and save reports' }],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: {
    probe: { method: 'GET', url: '/api/v1/reports/saved' },
  },
  routes: reportsRoutes,
});
