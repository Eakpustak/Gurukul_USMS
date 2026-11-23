import { ATTENDANCE_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'attendance',
  nav: [
    {
      label: 'Attendance',
      icon: 'calendar-check',
      to: '/attendance',
      permission: ATTENDANCE_PERMISSIONS.read,
      shortcut: 'g t',
    },
  ],
  routes: [
    {
      path: '/attendance',
      title: 'Attendance',
      permission: ATTENDANCE_PERMISSIONS.read,
      component: () => import('./routes/AttendancePage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'attendance.today',
      label: "Take today's attendance",
      to: '/attendance',
      permission: ATTENDANCE_PERMISSIONS.mark,
    },
  ],
});
