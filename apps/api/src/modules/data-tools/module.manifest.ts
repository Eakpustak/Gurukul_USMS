import { defineModule } from '@usms/module-kit';
import { DATA_TOOLS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { dataRoutes } from './routes/data.routes.js';

export default defineModule<PlatformContext>({
  key: 'data-tools',
  name: 'Data import',
  description:
    'Bring students and staff in from Excel or CSV with a dry run and row-by-row errors.',
  version: '0.1.0',
  group: 'tools',
  icon: 'upload',
  defaultEnabled: true,
  // Entities plug in through ctx.imports, so data-tools depends on no business module.
  dependsOn: [],
  prefix: '/api/v1/data',
  pages: 1,
  permissions: [
    { key: DATA_TOOLS_PERMISSIONS.importCreate, description: 'Upload and check import files' },
    {
      key: DATA_TOOLS_PERMISSIONS.importCommit,
      description: 'Save checked imports to the register',
    },
    { key: DATA_TOOLS_PERMISSIONS.jobRead, description: 'See import history and error reports' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/data/imports' } },
  routes: dataRoutes,
});
