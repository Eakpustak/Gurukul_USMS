import { HOSTEL_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { hostelKey } from './api';

const outings = () =>
  unwrap(api.GET('/api/v1/hostel/outings', { params: { query: { view: 'waiting' } } }));

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 25,
      permission: P.outingApprove,
      queryKey: [...hostelKey, 'outings', 'waiting'],
      load: outings,
      rows: (d) => [
        {
          count: d.counts.waiting,
          label: d.counts.waiting === 1 ? 'hostel outing to approve' : 'hostel outings to approve',
          to: '/hostel/outings',
        },
        {
          count: d.counts.late,
          label: d.counts.late === 1 ? 'boarder late coming back' : 'boarders late coming back',
          to: '/hostel/outings',
        },
      ],
    }),
  ],
  numbers: [
    dashboardNumber({
      id: 'hostel.beds',
      order: 60,
      title: 'Hostel beds taken',
      icon: 'bed-double',
      permission: P.setupRead,
      to: '/hostel',
      queryKey: [...hostelKey, 'setup'],
      load: () => unwrap(api.GET('/api/v1/hostel/setup')),
      show: (d) =>
        d.totals.beds
          ? { value: d.totals.taken, hint: `of ${d.totals.beds}, ${d.totals.free} free` }
          : null,
    }),
    dashboardNumber({
      id: 'hostel.out',
      order: 61,
      title: 'Boarders out now',
      icon: 'house',
      permission: P.outingApprove,
      desk: true,
      to: '/hostel/outings',
      queryKey: [...hostelKey, 'outings', 'waiting'],
      load: outings,
      show: (d) => ({
        value: d.counts.out,
        hint: d.counts.late ? `${d.counts.late} late` : 'none late',
      }),
    }),
  ],
};
