import { defineModule } from '@usms/module-kit';
import { CERTIFICATES_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { certificatesRoutes } from './routes/certificates.routes.js';

export default defineModule<PlatformContext>({
  key: 'certificates',
  name: 'Certificates',
  description:
    'Bonafide and Character certificates from the student record: office prepares, principal issues, QR to verify.',
  version: '0.1.0',
  group: 'lifecycle',
  icon: 'award',
  defaultEnabled: false,
  dependsOn: ['students', 'academics', 'core.settings', 'core.notifications', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: P.read, description: 'See the certificates register' },
    { key: P.request, description: 'Prepare certificates for the principal' },
    { key: P.approve, description: 'Issue, decline and cancel certificates' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/certificates' } },
  routes: certificatesRoutes,
});
