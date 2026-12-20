import { todayIst, VISITORS_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { visitorsKey } from './api';

const passes = () =>
  unwrap(api.GET('/api/v1/visitors/passes', { params: { query: { date: todayIst() } } }));

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 5,
      permission: P.passApprove,
      queryKey: [...visitorsKey, 'passes', 'today'],
      load: passes,
      rows: (d) => {
        const n = d.passes.filter((p) => p.status === 'requested').length;
        return [
          {
            count: n,
            label: n === 1 ? 'gate pass to approve' : 'gate passes to approve',
            to: '/visitors/passes',
          },
        ];
      },
    }),
    waitingFor({
      order: 6,
      permission: P.record,
      desk: true,
      queryKey: [...visitorsKey, 'passes', 'today'],
      load: passes,
      rows: (d) => {
        const n = d.passes.filter((p) => p.status === 'approved').length;
        return [
          {
            count: n,
            label: n === 1 ? 'child to hand over at the gate' : 'children to hand over at the gate',
            to: '/visitors/passes',
          },
        ];
      },
    }),
  ],
  numbers: [
    dashboardNumber({
      id: 'visitors.inside',
      order: 40,
      title: 'Visitors inside',
      icon: 'door',
      permission: P.read,
      to: '/visitors',
      queryKey: [...visitorsKey, 'today'],
      load: () => unwrap(api.GET('/api/v1/visitors', { params: { query: { date: todayIst() } } })),
      show: (d) => ({ value: d.inside, hint: `${d.left} left today` }),
    }),
    dashboardNumber({
      id: 'visitors.passes',
      order: 41,
      title: 'Gate passes today',
      icon: 'shield-check',
      permission: P.record,
      desk: true,
      to: '/visitors/passes',
      queryKey: [...visitorsKey, 'passes', 'today'],
      load: passes,
      show: (d) => ({
        value: d.passes.length,
        hint: `${d.passes.filter((p) => p.status === 'left').length} left with someone`,
      }),
    }),
  ],
};
