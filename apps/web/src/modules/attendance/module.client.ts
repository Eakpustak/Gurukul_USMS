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
  widgets: {
    'attendance.today': {
      title: 'Attendance today',
      order: 10,
      permission: ATTENDANCE_PERMISSIONS.read,
      component: () => import('./TodayWidget'),
    },
    // Teachers only (own-class scope); the office's `all` scope doesn't match.
    'attendance.my-class': {
      title: 'My class',
      order: 20,
      permission: `${ATTENDANCE_PERMISSIONS.read}:own-class`,
      component: () => import('./MyClassWidget'),
    },
  },
  childCards: {
    'attendance.child': {
      order: 10,
      permission: ATTENDANCE_PERMISSIONS.childRead,
      component: () => import('./ChildAttendanceCard'),
    },
    'attendance.leave': {
      order: 15,
      permission: ATTENDANCE_PERMISSIONS.leaveRequest,
      component: () => import('./ChildLeaveCard'),
    },
  },
  studentPanels: {
    'attendance.year': {
      order: 10,
      permission: ATTENDANCE_PERMISSIONS.read,
      component: () => import('./StudentYearPanel'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'attendance.leave',
      label: 'Leave requests',
      to: '/attendance?tab=leave',
      permission: ATTENDANCE_PERMISSIONS.leaveReview,
    },
    {
      id: 'attendance.corrections',
      label: 'Attendance corrections',
      to: '/attendance?tab=corrections',
      permission: ATTENDANCE_PERMISSIONS.read,
    },
    {
      id: 'attendance.summary',
      label: 'Attendance summary (month, all sections)',
      to: '/attendance?tab=summary',
      permission: ATTENDANCE_PERMISSIONS.read,
    },
    {
      id: 'attendance.register',
      label: 'Attendance register (monthly)',
      to: '/attendance?tab=register',
      permission: ATTENDANCE_PERMISSIONS.read,
    },
    {
      id: 'attendance.today',
      label: "Take today's attendance",
      to: '/attendance',
      permission: ATTENDANCE_PERMISSIONS.mark,
      quick: { order: 10, label: 'Take attendance', icon: 'calendar-check' },
    },
  ],
});
