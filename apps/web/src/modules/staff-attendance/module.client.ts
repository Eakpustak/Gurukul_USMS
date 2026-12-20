import { STAFF_ATTENDANCE_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'staff-attendance',
  nav: [
    {
      label: 'Staff attendance',
      icon: 'calendar-check',
      to: '/staff-attendance',
      permission: P.read,
    },
  ],
  routes: [
    {
      path: '/staff-attendance',
      title: 'Staff attendance',
      permission: P.read,
      component: () => import('./routes/StaffAttendancePage'),
    },
  ],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'staff-attendance.day',
      label: 'Staff attendance',
      to: '/staff-attendance',
      permission: P.read,
    },
  ],
});
