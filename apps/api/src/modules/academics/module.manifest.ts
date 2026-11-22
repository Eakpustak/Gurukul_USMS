import { defineModule } from '@usms/module-kit';
import { ACADEMICS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { academicsRoutes } from './routes/academics.routes.js';

export default defineModule<PlatformContext>({
  key: 'academics',
  name: 'Classes & sections',
  description: 'The class ladder for each academic year: Nursery to 12, streams and sections.',
  version: '0.1.0',
  group: 'academics',
  icon: 'school',
  // Nearly everything depends on classes (MODULES.md §6), so it starts on.
  defaultEnabled: true,
  dependsOn: ['core.settings'],
  pages: 1,
  permissions: [
    { key: ACADEMICS_PERMISSIONS.classRead, description: 'View classes and sections' },
    {
      key: ACADEMICS_PERMISSIONS.classManage,
      description: 'Add, edit and delete classes and sections',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: ['academics.classes.created'], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/academics/classes' } },
  routes: academicsRoutes,
});
