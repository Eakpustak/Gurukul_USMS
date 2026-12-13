import { defineModule } from '@usms/module-kit';
import { VISITORS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { visitorsRoutes } from './routes/visitors.routes.js';

export default defineModule<PlatformContext>({
  key: 'visitors',
  name: 'Visitors',
  description:
    'The gate register: visitors checked in with whom they meet, an optional photo and only the last 4 of their ID, and checked out when they leave.',
  version: '0.2.0',
  group: 'campus',
  icon: 'door',
  defaultEnabled: false,
  dependsOn: ['students', 'core.settings', 'core.rbac', 'core.files', 'core.notifications'],
  pages: 2,
  permissions: [
    { key: P.read, description: 'See the visitor register' },
    { key: P.record, description: 'Check visitors in and out and correct their details' },
    { key: P.pickupRead, description: 'See who may collect a child' },
    { key: P.pickupManage, description: 'Add and remove people on a child’s pickup list' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/visitors' } },
  routes: visitorsRoutes,
});
