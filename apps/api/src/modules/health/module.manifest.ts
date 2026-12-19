import { defineModule } from '@usms/module-kit';
import { HEALTH_FLAGS, HEALTH_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { healthRoutes } from './routes/health.routes.js';

export default defineModule<PlatformContext>({
  key: 'health',
  name: 'Health',
  description:
    'Each child’s health record kept by the school nurse (sealed, every view logged): alerts for teachers, parents’ suggestions, sick-room visits, vaccinations and check-ups; erased 3 years after a child leaves.',
  version: '0.5.0',
  group: 'campus',
  icon: 'heart-pulse',
  defaultEnabled: false,
  staysWritable: true,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac', 'core.notifications'],
  pages: 3,
  permissions: [
    { key: P.profileRead, description: 'See a child’s whole health profile (each view is logged)' },
    { key: P.profileManage, description: 'Change a child’s health profile' },
    { key: P.alertRead, description: 'See children’s health alerts and emergency steps' },
    { key: P.suggestionReview, description: 'See and decide parents’ suggested changes' },
    { key: P.childRead, description: 'Parents: see their child’s health card' },
    { key: P.visitRead, description: 'See the sick-room register' },
    { key: P.visitRecord, description: 'Record sick-room visits' },
    {
      key: P.suggestionCreate,
      description: 'Parents: suggest changes to their child’s health record',
    },
  ],
  flags: [
    {
      key: HEALTH_FLAGS.parentView,
      default: false,
      description: 'Parents see their children’s health card and suggest changes for the nurse',
    },
  ],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/health/alerts' } },
  routes: healthRoutes,
});
