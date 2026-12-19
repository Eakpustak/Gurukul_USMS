import { defineModule } from '@usms/module-kit';
import { PAYROLL_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { payrollRoutes } from './routes/payroll.routes.js';

export default defineModule<PlatformContext>({
  key: 'payroll',
  name: 'Payroll',
  description: 'Staff salaries, the monthly payroll and payslips.',
  version: '0.4.0',
  group: 'money',
  icon: 'banknote',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.notifications', 'core.rbac'],
  optionalWith: ['leave'],
  pages: 5,
  permissions: [
    { key: P.salaryRead, description: 'See pay heads, templates and salaries' },
    { key: P.setupManage, description: 'Add and change pay heads and salary templates' },
    { key: P.salaryManage, description: 'Set and change staff salaries' },
    { key: P.runPrepare, description: 'Prepare a month’s payroll: TDS, PT and notes' },
    { key: P.runApprove, description: 'Approve (lock) or reopen a month’s payroll' },
    { key: P.payslipOwn, description: 'See and download one’s own payslips' },
    { key: P.runPay, description: 'Bank file and marking an approved month paid' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/payroll/setup' } },
  routes: payrollRoutes,
});
