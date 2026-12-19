import { defineModule } from '@usms/module-kit';
import { VISITORS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { visitorsRoutes } from './routes/visitors.routes.js';

export default defineModule<PlatformContext>({
  key: 'visitors',
  name: 'Visitors',
  description:
    'The gate register (visitors checked in and out, only the last 4 of an ID), who may collect each child, and gate passes the office approves for children leaving early.',
  version: '0.4.0',
  group: 'campus',
  icon: 'door',
  defaultEnabled: false,
  staysWritable: true,
  dependsOn: ['students', 'core.settings', 'core.rbac', 'core.files', 'core.notifications'],
  pages: 3,
  permissions: [
    { key: P.read, description: 'See the visitor register' },
    { key: P.record, description: 'Check visitors in and out and correct their details' },
    { key: P.pickupRead, description: 'See who may collect a child' },
    { key: P.pickupManage, description: 'Add and remove people on a child’s pickup list' },
    { key: P.passRead, description: 'See gate passes' },
    { key: P.passRequest, description: 'Ask for a gate pass, hand the child over, cancel' },
    { key: P.passApprove, description: 'Approve or refuse gate passes, or issue them directly' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/visitors' } },
  routes: visitorsRoutes,
});
