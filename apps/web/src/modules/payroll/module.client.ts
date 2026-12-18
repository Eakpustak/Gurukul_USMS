import { PAYROLL_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'payroll',
  nav: [{ label: 'Payroll', icon: 'banknote', to: '/payroll', permission: P.salaryRead }],
  routes: [
    {
      path: '/payroll',
      title: 'Salaries',
      permission: P.salaryRead,
      component: () => import('./routes/SalariesPage'),
    },
    {
      path: '/payroll/setup',
      title: 'Pay heads and templates',
      permission: P.salaryRead,
      component: () => import('./routes/SetupPage'),
    },
  ],
  widgets: {},
  commands: [
    { id: 'payroll.salaries', label: 'Salaries', to: '/payroll', permission: P.salaryRead },
    {
      id: 'payroll.setup',
      label: 'Pay heads and templates',
      to: '/payroll/setup',
      permission: P.salaryRead,
    },
  ],
});
