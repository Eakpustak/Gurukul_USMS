import { PAYROLL_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { payrollKey } from './api';

const runs = () => unwrap(api.GET('/api/v1/payroll/runs'));

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 46,
      permission: P.runApprove,
      queryKey: [...payrollKey, 'runs'],
      load: runs,
      rows: (d) => {
        const n = d.data.filter((r) => r.status === 'draft').length;
        return [
          {
            count: n,
            label: n === 1 ? 'month of payroll to approve' : 'months of payroll to approve',
            to: '/payroll/runs',
          },
        ];
      },
    }),
    waitingFor({
      order: 47,
      permission: P.runPay,
      queryKey: [...payrollKey, 'runs'],
      load: runs,
      rows: (d) => {
        const n = d.data.filter((r) => r.status === 'approved').length;
        return [
          {
            count: n,
            label: n === 1 ? 'month of payroll to pay' : 'months of payroll to pay',
            to: '/payroll/runs',
          },
        ];
      },
    }),
  ],
  numbers: [],
};
