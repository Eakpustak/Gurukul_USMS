import { defineModule } from '@usms/module-kit';
import { ATTENDANCE_FLAGS, ATTENDANCE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { attendanceRoutes } from './routes/attendance.routes.js';

export default defineModule<PlatformContext>({
  key: 'attendance',
  name: 'Attendance',
  description: 'Daily class-wise attendance on a phone, with audited changes to past days.',
  version: '0.9.0',
  group: 'academics',
  icon: 'calendar-check',
  defaultEnabled: false,
  staysWritable: true,
  dependsOn: ['academics', 'students', 'core.settings', 'core.notifications', 'core.rbac'],
  optionalWith: ['visitors'],
  pages: 1,
  permissions: [
    { key: ATTENDANCE_PERMISSIONS.read, description: 'View attendance' },
    { key: ATTENDANCE_PERMISSIONS.mark, description: "Take or change today's attendance" },
    {
      key: ATTENDANCE_PERMISSIONS.amend,
      description: 'Change attendance of a past day (reason required)',
    },
    { key: ATTENDANCE_PERMISSIONS.childRead, description: "See your own children's attendance" },
    { key: ATTENDANCE_PERMISSIONS.leaveRequest, description: 'Ask for leave for your own child' },
    {
      key: ATTENDANCE_PERMISSIONS.leaveReview,
      description: 'Approve or reject leave requests',
    },
    {
      key: ATTENDANCE_PERMISSIONS.correctionRequest,
      description: 'Ask the office to correct a past day',
    },
  ],
  flags: [
    {
      key: ATTENDANCE_FLAGS.absenceAlerts,
      default: false,
      description: 'Tell parents in the app when their child is marked absent today',
    },
  ],
  widgets: ['attendance.today', 'attendance.my-class'],
  events: { publishes: ['attendance.marked'], subscribes: ['attendance.marked'] },
  contract: { probe: { method: 'GET', url: '/api/v1/attendance/day' } },
  routes: attendanceRoutes,
});
