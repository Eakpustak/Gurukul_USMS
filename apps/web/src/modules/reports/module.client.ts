import { REPORTS_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'reports',
  nav: [{ label: 'Reports', icon: 'chart-column', to: '/reports', permission: P.finance }],
  routes: [
    {
      path: '/reports',
      title: 'Income vs expense',
      permission: P.finance,
      component: () => import('./routes/IncomeExpensePage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'reports.income-expense',
      label: 'Income vs expense',
      to: '/reports',
      permission: P.finance,
      quick: { order: 49, label: 'Income vs expense', icon: 'banknote' },
    },
  ],
});
