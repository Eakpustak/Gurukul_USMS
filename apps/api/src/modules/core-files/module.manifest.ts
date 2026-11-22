import { defineModule } from '@usms/module-kit';
import type { PlatformContext } from '../../platform/context.js';
import { filesRoutes } from './routes/files.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.files',
  name: 'Files',
  description:
    'Stores uploads (photos, documents) and serves them through short-lived signed links.',
  version: '0.1.0',
  group: 'core',
  icon: 'paperclip',
  locked: true,
  prefix: '/api/v1',
  pages: 0,
  permissions: [],
  routes: filesRoutes,
});
