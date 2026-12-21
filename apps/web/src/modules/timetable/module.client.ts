import { TIMETABLE_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'timetable',
  nav: [
    {
      label: 'Timetable',
      icon: 'calendar-clock',
      to: '/timetable/grid',
      pages: ['/timetable'],
      permission: TIMETABLE_PERMISSIONS.gridRead,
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
    {
      path: '/timetable/substitutes',
      title: 'Substitutes',
      permission: TIMETABLE_PERMISSIONS.coverManage,
      component: () => import('./routes/SubstitutesPage'),
    },
  ],
  widgets: {
    'timetable.today': {
      title: "Today's classes",
      order: 5,
      teaching: true,
      link: { label: 'My week', to: '/timetable/teachers' },
      permission: TIMETABLE_PERMISSIONS.gridRead,
      component: () => import('./TodayWidget'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'timetable.substitutes',
      label: 'Substitutes',
      to: '/timetable/substitutes',
      permission: TIMETABLE_PERMISSIONS.coverManage,
      quick: { order: 32, label: 'Arrange substitutes', icon: 'calendar-clock' },
    },
    {
      id: 'timetable.teachers',
      label: 'Teacher timetables (my timetable)',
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
