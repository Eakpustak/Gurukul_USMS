import { defineModule } from '@usms/module-kit';
import { ADMISSIONS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { admissionsRoutes } from './routes/admissions.routes.js';

export default defineModule<PlatformContext>({
  key: 'admissions',
  name: 'Admissions',
  description:
    'Enquiries and applications for the new session, by class, from first call to offer.',
  version: '0.8.0',
  group: 'lifecycle',
  icon: 'user-plus',
  defaultEnabled: false,
  dependsOn: [
    'academics',
    'students',
    'core.settings',
    'core.notifications',
    'core.rbac',
    'core.auth',
  ],
  optionalWith: ['fees', 'rte'],
  pages: 1,
  permissions: [
    { key: ADMISSIONS_PERMISSIONS.read, description: 'See the admissions register' },
    {
      key: ADMISSIONS_PERMISSIONS.write,
      description: 'Record enquiries and applications and move them between stages',
    },
    {
      key: ADMISSIONS_PERMISSIONS.seats,
      description: 'Set seats and the test stage per class, and offer beyond the seats',
    },
    {
      key: ADMISSIONS_PERMISSIONS.form,
      description: 'Turn the public online form on or off and set its year, intro and consent',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: ['fees.form_fee.paid'] },
  contract: { probe: { method: 'GET', url: '/api/v1/admissions/options' } },
  routes: admissionsRoutes,
});
