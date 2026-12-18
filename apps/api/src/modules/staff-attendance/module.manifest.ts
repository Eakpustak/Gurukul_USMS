import { defineModule } from '@usms/module-kit';
import { STAFF_ATTENDANCE_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { staffAttendanceRoutes } from './routes/staff-attendance.routes.js';

export default defineModule<PlatformContext>({
  key: 'staff-attendance',
  name: 'Staff attendance',
  description:
    'A daily staff register kept by the office, with leave filled in and a monthly summary.',
  version: '0.1.0',
  group: 'people',
  icon: 'calendar-check',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.rbac'],
  optionalWith: ['leave'],
  pages: 1,
  permissions: [
    { key: P.read, description: 'See the staff register and monthly summary' },
    { key: P.mark, description: 'Mark staff present, absent, half day or late' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/staff-attendance/day' } },
  routes: staffAttendanceRoutes,
});
