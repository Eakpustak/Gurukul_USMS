import { defineModule } from '@usms/module-kit';
import { STAFF_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { staffRoutes } from './routes/staff.routes.js';

export default defineModule<PlatformContext>({
  key: 'staff',
  name: 'Staff',
  description: 'Staff register, class teachers, and app logins with roles.',
  version: '0.1.0',
  group: 'people',
  icon: 'id-card',
  defaultEnabled: true,
  dependsOn: ['academics', 'core.settings', 'core.auth', 'core.rbac'],
  pages: 2,
  permissions: [
    { key: STAFF_PERMISSIONS.staffRead, description: 'View staff' },
    { key: STAFF_PERMISSIONS.staffManage, description: 'Add and edit staff, set class teachers' },
    {
      key: STAFF_PERMISSIONS.accessManage,
      description: 'Give staff logins and choose their roles',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/staff' } },
  routes: staffRoutes,
});
