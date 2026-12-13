import { defineModule } from '@usms/module-kit';
import { TRANSPORT_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { transportRoutes } from './routes/transport.routes.js';

export default defineModule<PlatformContext>({
  key: 'transport',
  name: 'Transport',
  description:
    'School buses and vans: routes with stops and times, vehicles with driver and attendant, the school’s fare rule and the students who ride.',
  version: '0.4.0',
  group: 'campus',
  icon: 'bus',
  defaultEnabled: false,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac'],
  pages: 2,
  permissions: [
    { key: P.read, description: 'See routes, stops, vehicles and fares' },
    { key: P.manage, description: 'Keep routes, stops and vehicles' },
    { key: P.fares, description: 'Choose the fare rule and set fares' },
    { key: P.childRead, description: 'Parents: their child’s route, stop, times and attendant' },
    { key: P.seats, description: 'Add a student beyond a vehicle’s seats, with a reason' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/transport' } },
  routes: transportRoutes,
});
