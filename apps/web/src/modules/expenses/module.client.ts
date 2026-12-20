import { EXPENSES_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'expenses',
  nav: [{ label: 'Expenses', icon: 'receipt', to: '/expenses', permission: P.read }],
  routes: [
    {
      path: '/expenses',
      title: 'Expenses',
      permission: P.read,
      component: () => import('./routes/ExpensesPage'),
    },
    {
      path: '/expenses/setup',
      title: 'Expense categories',
      permission: P.read,
      component: () => import('./routes/SetupPage'),
    },
  ],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    { id: 'expenses.list', label: 'Expenses', to: '/expenses', permission: P.read },
    {
      id: 'expenses.record',
      label: 'Record an expense',
      to: '/expenses',
      permission: P.record,
      quick: { order: 36, label: 'Record an expense', icon: 'wallet' },
    },
    {
      id: 'expenses.setup',
      label: 'Expense categories',
      to: '/expenses/setup',
      permission: P.read,
    },
  ],
});
