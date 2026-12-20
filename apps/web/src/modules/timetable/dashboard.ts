import { TIMETABLE_PERMISSIONS as P, todayIst } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { timetableKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 8,
      permission: P.coverManage,
      queryKey: [...timetableKey, 'cover', 'today'],
      load: () =>
        unwrap(api.GET('/api/v1/timetable/cover', { params: { query: { date: todayIst() } } })),
      rows: (d) => [
        {
          count: d.open,
          label:
            d.open === 1 ? 'period without a teacher today' : 'periods without a teacher today',
          to: '/timetable/substitutes',
        },
      ],
    }),
  ],
  numbers: [],
};
