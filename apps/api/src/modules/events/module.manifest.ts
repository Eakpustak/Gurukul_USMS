import { defineModule } from '@usms/module-kit';
import { EVENTS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { eventsRoutes } from './routes/events.routes.js';

export default defineModule<PlatformContext>({
  key: 'events',
  name: 'Events',
  description:
    'School events (PTMs, exams, sports days…) alongside holidays, for staff and parents.',
  version: '0.3.0',
  group: 'engagement',
  icon: 'calendar-days',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings', 'core.notifications', 'core.rbac'],
  optionalWith: ['exams', 'timetable'],
  pages: 1,
  permissions: [
    { key: EVENTS_PERMISSIONS.read, description: "See the school's events" },
    { key: EVENTS_PERMISSIONS.manage, description: 'Add, change and remove events' },
  ],
  flags: [],
  widgets: ['events.coming-up'],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/events' } },
  routes: eventsRoutes,
});
