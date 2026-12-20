import { STAFF_LEAVE_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { leaveKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 20,
      permission: P.approve,
      queryKey: [...leaveKey, 'list', { status: 'pending' }],
      load: () =>
        unwrap(api.GET('/api/v1/leave/requests', { params: { query: { status: 'pending' } } })),
      rows: (d) => [
        {
          count: d.data.length,
          label: d.data.length === 1 ? 'staff leave request' : 'staff leave requests',
          to: '/leave?tab=requests',
        },
      ],
    }),
  ],
  numbers: [],
};
