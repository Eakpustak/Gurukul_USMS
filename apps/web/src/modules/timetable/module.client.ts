import { TIMETABLE_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'timetable',
  nav: [
    {
      label: 'Timetable',
      icon: 'calendar-clock',
      to: '/timetable',
      permission: TIMETABLE_PERMISSIONS.bellRead,
    },
  ],
  routes: [
    {
      path: '/timetable',
      title: 'Timetable',
      permission: TIMETABLE_PERMISSIONS.bellRead,
      component: () => import('./routes/TimetablePage'),
    },
    {
      path: '/timetable/grid',
      title: 'Weekly timetable',
      permission: TIMETABLE_PERMISSIONS.gridRead,
      component: () => import('./routes/GridPage'),
    },
    {
      path: '/timetable/teachers',
      title: 'Teacher timetable',
      permission: TIMETABLE_PERMISSIONS.gridRead,
      component: () => import('./routes/TeachersPage'),
    },
  ],
  widgets: {
    'timetable.today': {
      title: "Today's classes",
      size: '2x2',
      permission: TIMETABLE_PERMISSIONS.gridRead,
      component: () => import('./TodayWidget'),
    },
  },
  commands: [
    {
      id: 'timetable.teachers',
      label: 'My timetable',
      to: '/timetable/teachers',
      permission: TIMETABLE_PERMISSIONS.gridRead,
    },
    {
      id: 'timetable.grid',
      label: 'Timetable grid',
      to: '/timetable/grid',
      permission: TIMETABLE_PERMISSIONS.gridRead,
    },
    {
      id: 'timetable.bells',
      label: 'Bell schedules',
      to: '/timetable',
      permission: TIMETABLE_PERMISSIONS.bellRead,
    },
  ],
});
