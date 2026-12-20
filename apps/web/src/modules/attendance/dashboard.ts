import { ATTENDANCE_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { attendanceKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 10,
      permission: P.leaveReview,
      queryKey: [...attendanceKey, 'leave', 'review', 'pending'],
      load: () =>
        unwrap(
          api.GET('/api/v1/attendance/leave-requests', {
            params: { query: { status: 'pending' } },
          }),
        ),
      rows: (d) => [
        {
          count: d.data.length,
          label: d.data.length === 1 ? 'student leave request' : 'student leave requests',
          to: '/attendance?tab=leave',
        },
      ],
    }),
    waitingFor({
      order: 12,
      permission: P.amend,
      queryKey: [...attendanceKey, 'corrections', 'pending'],
      load: () =>
        unwrap(
          api.GET('/api/v1/attendance/corrections', { params: { query: { status: 'pending' } } }),
        ),
      rows: (d) => [
        {
          count: d.pendingCount,
          label: d.pendingCount === 1 ? 'attendance correction' : 'attendance corrections',
          to: '/attendance?tab=corrections',
        },
      ],
    }),
  ],
  numbers: [],
};
