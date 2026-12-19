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
  commands: [
    { id: 'expenses.list', label: 'Expenses', to: '/expenses', permission: P.read },
    { id: 'expenses.record', label: 'Record an expense', to: '/expenses', permission: P.record },
    {
      id: 'expenses.setup',
      label: 'Expense categories',
      to: '/expenses/setup',
      permission: P.read,
    },
  ],
});
