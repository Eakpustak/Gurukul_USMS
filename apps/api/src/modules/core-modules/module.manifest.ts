import { defineModule } from '@usms/module-kit';
import { CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { modulesRoutes } from './routes/modules.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.modules',
  name: 'Modules & flags',
  description: 'Switch modules and sub-features on or off. Disabling hides, never deletes.',
  version: '0.1.0',
  group: 'core',
  icon: 'blocks',
  locked: true,
  dependsOn: ['core.rbac', 'core.audit', 'core.settings'],
  prefix: '/api/v1',
  pages: 1,
  permissions: [
    { key: CORE_PERMISSIONS.moduleRead, description: 'View modules and their status' },
    { key: CORE_PERMISSIONS.moduleManage, description: 'Turn modules on or off' },
    { key: CORE_PERMISSIONS.flagManage, description: 'Turn feature flags on or off' },
  ],
  events: { publishes: ['system.module.toggled', 'system.flag.toggled'] },
  routes: modulesRoutes,
});
