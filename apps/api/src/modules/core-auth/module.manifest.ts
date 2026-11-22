import { defineModule } from '@usms/module-kit';
import type { PlatformContext } from '../../platform/context.js';
import { authRoutes } from './routes/auth.routes.js';

export default defineModule<PlatformContext>({
  key: 'core.auth',
  name: 'Sign-in & sessions',
  description: 'Email + password sign-in, rotating refresh sessions, sign-out.',
  version: '0.1.0',
  group: 'core',
  icon: 'key-round',
  locked: true,
  prefix: '/api/v1',
  pages: 1,
  routes: authRoutes,
});
