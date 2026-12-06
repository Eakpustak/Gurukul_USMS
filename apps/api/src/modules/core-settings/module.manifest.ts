import { defineModule } from '@usms/module-kit';
import { CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { settingsRoutes } from './routes/settings.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.settings',
  name: 'School settings',
  description:
    'School profile and academic years. Everything else reads the current year from here.',
  version: '0.4.0',
  group: 'core',
  icon: 'settings',
  locked: true,
  dependsOn: ['core.rbac', 'core.audit'],
  prefix: '/api/v1',
  pages: 1,
  permissions: [
    { key: CORE_PERMISSIONS.profileRead, description: 'View the school profile' },
    { key: CORE_PERMISSIONS.profileManage, description: 'Edit the school profile' },
    { key: CORE_PERMISSIONS.yearRead, description: 'View academic years' },
    { key: CORE_PERMISSIONS.yearManage, description: 'Add, edit and switch academic years' },
    { key: CORE_PERMISSIONS.calendarRead, description: 'See terms, working days and holidays' },
    { key: CORE_PERMISSIONS.calendarManage, description: 'Set terms, weekly offs and holidays' },
  ],
  events: { publishes: ['settings.profile.updated', 'settings.year.current_changed'] },
  routes: settingsRoutes,
});
