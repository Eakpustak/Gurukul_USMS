import { TRANSPORT_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, type ModuleDashboard } from '../../app/module-kit';
import { transportKey } from './api';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const overview = () => unwrap(api.GET('/api/v1/transport'));

export const dashboard: ModuleDashboard = {
  waiting: [],
  numbers: [
    dashboardNumber({
      id: 'transport.riders',
      order: 68,
      title: 'Students on the bus',
      icon: 'bus',
      permission: P.manage,
      to: '/transport/riders',
      queryKey: [...transportKey, 'overview'],
      load: overview,
      show: (d) => ({
        value: d.routes.reduce((n, r) => n + r.riders, 0),
        hint: `on ${plural(d.routes.filter((r) => r.active).length, 'route')}`,
      }),
    }),
    dashboardNumber({
      id: 'transport.vehicles',
      order: 69,
      title: 'Vehicles',
      icon: 'bus',
      permission: P.manage,
      desk: true,
      to: '/transport',
      queryKey: [...transportKey, 'overview'],
      load: overview,
      show: (d) => {
        const without = d.routes.filter((r) => r.active && !r.vehicleId).length;
        return {
          value: d.vehicles.filter((v) => v.active).length,
          hint: without ? `${plural(without, 'route')} without one` : 'every route has one',
        };
      },
    }),
  ],
};
