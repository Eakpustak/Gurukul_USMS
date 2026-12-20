import { EXPENSES_PERMISSIONS as P, formatPaise } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { expensesKey } from './api';

const month = () => unwrap(api.GET('/api/v1/expenses/', { params: { query: {} } }));

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 45,
      permission: P.approve,
      queryKey: [...expensesKey, 'this-month'],
      load: month,
      rows: (d) => [
        {
          count: d.totals.pending,
          label: d.totals.pending === 1 ? 'expense to approve' : 'expenses to approve',
          to: '/expenses?status=pending',
        },
      ],
    }),
  ],
  numbers: [
    dashboardNumber({
      id: 'expenses.month',
      order: 50,
      title: 'Spent this month',
      icon: 'wallet',
      permission: P.read,
      to: '/expenses',
      queryKey: [...expensesKey, 'this-month'],
      load: month,
      show: (d) => ({
        value: d.totals.countedPaise,
        format: formatPaise,
        step: 100,
        hint: d.totals.pending
          ? `${formatPaise(d.totals.pendingPaise)} more waiting for approval`
          : 'in approved expenses',
      }),
    }),
  ],
};
