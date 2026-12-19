import { defineModule } from '@usms/module-kit';
import type { PlatformContext } from '../../platform/context.js';
import { notificationsRoutes } from './routes/notifications.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.notifications',
  name: 'Notifications',
  description: 'Personal inbox with live updates. Modules notify people about things to act on.',
  version: '0.3.0',
  group: 'core',
  icon: 'bell',
  locked: true,
  prefix: '/api/v1',
  dependsOn: ['core.auth'],
  pages: 0,
  permissions: [],
  events: { publishes: [], subscribes: ['auth.account.deleted'] },
  routes: notificationsRoutes,
});
