import { defineModule } from '@usms/module-kit';
import { HEALTH_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { healthRoutes } from './routes/health.routes.js';

export default defineModule<PlatformContext>({
  key: 'health',
  name: 'Health',
  description:
    'Each child’s health profile kept by the school nurse (sealed, every view logged), with alert lines and emergency steps for teachers and the office.',
  version: '0.1.0',
  group: 'campus',
  icon: 'heart-pulse',
  defaultEnabled: false,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: P.profileRead, description: 'See a child’s whole health profile (each view is logged)' },
    { key: P.profileManage, description: 'Change a child’s health profile' },
    { key: P.alertRead, description: 'See children’s health alerts and emergency steps' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/health/alerts' } },
  routes: healthRoutes,
});
