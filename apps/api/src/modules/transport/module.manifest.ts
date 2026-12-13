import { defineModule } from '@usms/module-kit';
import { TRANSPORT_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { transportRoutes } from './routes/transport.routes.js';

export default defineModule<PlatformContext>({
  key: 'transport',
  name: 'Transport',
  description:
    'School buses and vans: routes with stops and times, vehicles with driver and attendant, and the school’s fare rule.',
  version: '0.1.0',
  group: 'campus',
  icon: 'bus',
  defaultEnabled: false,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: P.read, description: 'See routes, stops, vehicles and fares' },
    { key: P.manage, description: 'Keep routes, stops and vehicles' },
    { key: P.fares, description: 'Choose the fare rule and set fares' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/transport' } },
  routes: transportRoutes,
});
