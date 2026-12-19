import { defineModule } from '@usms/module-kit';
import { CORE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { authRoutes } from './routes/auth.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.auth',
  name: 'Sign-in & sessions',
  description:
    'Staff and parent sign-in (password, code or Google, chosen per school), sessions, sign-out.',
  version: '0.6.0',
  group: 'core',
  icon: 'key-round',
  locked: true,
  prefix: '/api/v1',
  pages: 1,
  permissions: [
    {
      key: CORE_PERMISSIONS.signInManage,
      description:
        'Choose how parents may sign in (mobile/email code, password) and switch Google sign-in on',
    },
  ],
  events: { publishes: ['auth.account.deleted'], subscribes: [] },
  routes: authRoutes,
});
