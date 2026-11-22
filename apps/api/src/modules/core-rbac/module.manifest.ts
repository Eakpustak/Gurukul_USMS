import { defineModule } from '@usms/module-kit';
import { CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { rbacRoutes } from './routes/rbac.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.rbac',
  name: 'Roles & permissions',
  description: 'Who can do what: roles, scoped permissions, user-role links.',
  version: '0.1.0',
  group: 'core',
  icon: 'shield-check',
  locked: true,
  prefix: '/api/v1',
  pages: 1,
  permissions: [
    { key: CORE_PERMISSIONS.roleRead, description: 'View roles and their permissions' },
    { key: CORE_PERMISSIONS.roleManage, description: 'Change what a role can do' },
    { key: CORE_PERMISSIONS.userRead, description: 'View users and their roles' },
  ],
  routes: rbacRoutes,
});
