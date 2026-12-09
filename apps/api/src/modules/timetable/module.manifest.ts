import { defineModule } from '@usms/module-kit';
import { TIMETABLE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { timetableRoutes } from './routes/timetable.routes.js';

export default defineModule<PlatformContext>({
  key: 'timetable',
  name: 'Timetable',
  description:
    "The school's bell schedules and each section's weekly timetable, with clash checks and dated versions.",
  version: '0.5.0',
  group: 'academics',
  icon: 'calendar-clock',
  defaultEnabled: false,
  dependsOn: ['academics', 'staff', 'core.settings', 'core.notifications'],
  // Teachers on approved staff leave show on the substitution board while leave is on.
  optionalWith: ['leave'],
  pages: 4,
  permissions: [
    { key: TIMETABLE_PERMISSIONS.bellRead, description: 'See the bell schedules' },
    {
      key: TIMETABLE_PERMISSIONS.bellManage,
      description: 'Add, change and remove bell schedules',
    },
    { key: TIMETABLE_PERMISSIONS.gridRead, description: "See any section's weekly timetable" },
    {
      key: TIMETABLE_PERMISSIONS.gridManage,
      description: 'Build the weekly timetable and its dated versions',
    },
    {
      key: TIMETABLE_PERMISSIONS.coverManage,
      description: 'Assign substitutes; daily substitution list and monthly report',
    },
  ],
  flags: [],
  widgets: ['timetable.today'],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/timetable/bell-schedules' } },
  routes: timetableRoutes,
});
