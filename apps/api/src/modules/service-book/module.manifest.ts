import { defineModule } from '@usms/module-kit';
import { SERVICE_BOOK_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { serviceBookRoutes } from './routes/service-book.routes.js';

export default defineModule<PlatformContext>({
  key: 'service-book',
  name: 'Service book',
  description:
    'Each staff member’s service record: joining, posts, increments, trainings, awards, relieving.',
  version: '0.1.0',
  group: 'people',
  icon: 'book-user',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.rbac'],
  optionalWith: ['payroll'],
  pages: 2,
  permissions: [
    { key: P.read, description: 'See every staff member’s service book' },
    { key: P.write, description: 'Write and strike out lines' },
    { key: P.disciplinary, description: 'Write and strike out disciplinary lines' },
    { key: P.own, description: 'See one’s own service book' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/service-book/staff' } },
  routes: serviceBookRoutes,
});
