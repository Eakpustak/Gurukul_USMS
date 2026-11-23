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
  childCards: {
    'attendance.child': {
      order: 10,
      permission: ATTENDANCE_PERMISSIONS.childRead,
      component: () => import('./ChildAttendanceCard'),
    },
  },
  commands: [
    {
      id: 'attendance.today',
      label: "Take today's attendance",
      to: '/attendance',
      permission: ATTENDANCE_PERMISSIONS.mark,
    },
  ],
});
