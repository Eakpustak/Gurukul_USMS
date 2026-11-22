import { defineModule } from '@usms/module-kit';
import type { PlatformContext } from '../../platform/context.js';
import { demoRoutes } from './routes/demo.routes.js';

/**
 * Dummy module for Phase 0: proves the toggle loop end-to-end
 * (nav, lazy route, dashboard widget, flag, 403 MODULE_DISABLED). Safe to delete later.
 */
export default defineModule<PlatformContext>({
  key: 'demo',
  name: 'Thought of the day',
  description: 'A daily subhashita on the dashboard. Demo module that exercises the toggle system.',
  version: '0.1.0',
  group: 'engagement',
  icon: 'lamp',
  defaultEnabled: false,
  pages: 1,
  permissions: [{ key: 'demo:thought:read', description: 'Read the thought of the day' }],
  flags: [
    {
      key: 'demo.show_translation',
      default: false,
      description: 'Show the English meaning under each verse',
    },
  ],
  widgets: ['demo.thought'],
  contract: { probe: { method: 'GET', url: '/api/v1/demo/thought' } },
  routes: demoRoutes,
});
