import { defineModule } from '@usms/module-kit';
import { LIBRARY_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { libraryRoutes } from './routes/library.routes.js';

export default defineModule<PlatformContext>({
  key: 'library',
  name: 'Study material',
  description:
    'Notes, worksheets, question papers and links for classes or the whole school; parents see their child’s.',
  version: '0.1.0',
  group: 'academics',
  icon: 'library-big',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'staff', 'core.settings', 'core.files', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: LIBRARY_PERMISSIONS.read, description: 'See library material' },
    {
      key: LIBRARY_PERMISSIONS.manage,
      description: 'Add and change library material (teachers: own sections and subjects)',
    },
    {
      key: LIBRARY_PERMISSIONS.childRead,
      description: "See your own child's class material (parents)",
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/library/options' } },
  routes: libraryRoutes,
});
