import { defineModule } from '@usms/module-kit';
import { ATTENDANCE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { attendanceRoutes } from './routes/attendance.routes.js';

export default defineModule<PlatformContext>({
  key: 'attendance',
  name: 'Attendance',
  description: 'Daily class-wise attendance on a phone, with audited changes to past days.',
  version: '0.1.0',
  group: 'academics',
  icon: 'calendar-check',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings'],
  pages: 1,
  permissions: [
    { key: ATTENDANCE_PERMISSIONS.read, description: 'View attendance' },
    { key: ATTENDANCE_PERMISSIONS.mark, description: "Take or change today's attendance" },
    {
      key: ATTENDANCE_PERMISSIONS.amend,
      description: 'Change attendance of a past day (reason required)',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: ['attendance.marked'], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/attendance/day' } },
  routes: attendanceRoutes,
});
