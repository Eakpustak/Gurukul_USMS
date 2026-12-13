import { defineModule } from '@usms/module-kit';
import { VISITORS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { visitorsRoutes } from './routes/visitors.routes.js';

export default defineModule<PlatformContext>({
  key: 'visitors',
  name: 'Visitors',
  description:
    'The gate register: visitors checked in with whom they meet, an optional photo and only the last 4 of their ID, and checked out when they leave.',
  version: '0.1.0',
  group: 'campus',
  icon: 'door',
  defaultEnabled: false,
  dependsOn: ['core.settings', 'core.rbac', 'core.files'],
  pages: 1,
  permissions: [
    { key: P.read, description: 'See the visitor register' },
    { key: P.record, description: 'Check visitors in and out and correct their details' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/visitors' } },
  routes: visitorsRoutes,
});
