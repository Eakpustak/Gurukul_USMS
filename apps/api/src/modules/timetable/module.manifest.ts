import { defineModule } from '@usms/module-kit';
import { TIMETABLE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { timetableRoutes } from './routes/timetable.routes.js';

export default defineModule<PlatformContext>({
  key: 'timetable',
  name: 'Timetable',
  description: "The school's bell schedules; each section's weekly grid with clash checks follows.",
  version: '0.1.0',
  group: 'academics',
  icon: 'calendar-clock',
  defaultEnabled: false,
  dependsOn: ['academics', 'staff', 'core.settings'],
  pages: 1,
  permissions: [
    { key: TIMETABLE_PERMISSIONS.bellRead, description: 'See the bell schedules' },
    {
      key: TIMETABLE_PERMISSIONS.bellManage,
      description: 'Add, change and remove bell schedules',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/timetable/bell-schedules' } },
  routes: timetableRoutes,
});
