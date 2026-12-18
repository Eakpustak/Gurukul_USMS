import { defineModule } from '@usms/module-kit';
import { PAYROLL_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { payrollRoutes } from './routes/payroll.routes.js';

export default defineModule<PlatformContext>({
  key: 'payroll',
  name: 'Payroll',
  description: 'Staff salaries: pay heads, salary templates and each person’s salary.',
  version: '0.2.0',
  group: 'money',
  icon: 'banknote',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.rbac'],
  pages: 2,
  permissions: [
    { key: P.salaryRead, description: 'See pay heads, templates and salaries' },
    { key: P.setupManage, description: 'Add and change pay heads and salary templates' },
    { key: P.salaryManage, description: 'Set and change staff salaries' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/payroll/setup' } },
  routes: payrollRoutes,
});
