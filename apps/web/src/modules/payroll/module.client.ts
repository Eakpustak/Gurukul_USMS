import { PAYROLL_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'payroll',
  nav: [
    { label: 'Payroll', icon: 'banknote', to: '/payroll', permission: P.salaryRead },
    {
      label: 'My payslips',
      icon: 'banknote',
      to: '/payroll/my',
      permission: P.payslipOwn,
      own: true,
    },
  ],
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
    {
      path: '/payroll/runs',
      title: 'Monthly payroll',
      permission: P.salaryRead,
      component: () => import('./routes/RunPage'),
    },
    {
      path: '/payroll/bank',
      title: 'Bank accounts',
      permission: P.salaryRead,
      component: () => import('./routes/BankPage'),
    },
    {
      path: '/payroll/my',
      title: 'My payslips',
      permission: P.payslipOwn,
      component: () => import('./routes/MyPayslipsPage'),
    },
  ],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    { id: 'payroll.runs', label: 'Monthly payroll', to: '/payroll/runs', permission: P.salaryRead },
    { id: 'payroll.my', label: 'My payslips', to: '/payroll/my', permission: P.payslipOwn },
    { id: 'payroll.salaries', label: 'Salaries', to: '/payroll', permission: P.salaryRead },
    {
      id: 'payroll.setup',
      label: 'Pay heads and templates',
      to: '/payroll/setup',
      permission: P.salaryRead,
    },
  ],
});
