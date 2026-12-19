import { defineModule } from '@usms/module-kit';
import { PRIVACY_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { privacyRoutes } from './routes/privacy.routes.js';

export default defineModule<PlatformContext>({
  key: 'privacy',
  name: 'Privacy',
  description:
    'The school’s privacy notice, parents’ consent for each purpose, and requests for a copy or erasure of a child’s data.',
  version: '0.1.0',
  group: 'tools',
  icon: 'shield-check',
  defaultEnabled: false,
  // A consent withdrawn or a request decided is the law's clock, not a paid feature.
  staysWritable: true,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac', 'core.notifications'],
  optionalWith: ['fees'],
  pages: 3,
  permissions: [
    { key: P.read, description: 'See the privacy notice and every child’s consents' },
    { key: P.record, description: 'Record a signed paper consent form' },
    { key: P.notice, description: 'Write and publish the privacy notice' },
    { key: P.request, description: 'Write down a parent’s privacy request' },
    { key: P.decide, description: 'Decide privacy requests, open data copies, erase data' },
    { key: P.childConsent, description: 'Parents: read the notice and answer for their child' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/privacy/consents' } },
  routes: privacyRoutes,
});
