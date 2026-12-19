import { defineModule } from '@usms/module-kit';
import { CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { auditRoutes } from './routes/audit.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.audit',
  name: 'Audit log',
  description: 'Immutable record of every change: who, what, when, before and after.',
  version: '0.1.0',
  group: 'core',
  icon: 'scroll-text',
  locked: true,
  prefix: '/api/v1',
  dependsOn: ['core.notifications'],
  pages: 1,
  permissions: [{ key: CORE_PERMISSIONS.auditRead, description: 'View the audit log' }],
  routes: auditRoutes,
});
