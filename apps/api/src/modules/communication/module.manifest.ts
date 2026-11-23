import { defineModule } from '@usms/module-kit';
import { COMMUNICATION_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { communicationRoutes } from './routes/communication.routes.js';

export default defineModule<PlatformContext>({
  key: 'communication',
  name: 'Communication',
  description:
    'Notices to staff (all or by role) and parents (all or by class), with read receipts and bell alerts.',
  version: '0.2.0',
  group: 'comms',
  icon: 'megaphone',
  defaultEnabled: false,
  prefix: '/api/v1/notices',
  dependsOn: ['academics', 'students', 'core.settings', 'core.notifications', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: COMMUNICATION_PERMISSIONS.noticeRead, description: 'See notices addressed to you' },
    {
      key: COMMUNICATION_PERMISSIONS.noticeManage,
      description: 'Write, publish and archive notices; see who has read them',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: ['communication.notice.published'], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/notices' } },
  routes: communicationRoutes,
});
