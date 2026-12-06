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
  ],
  widgets: {},
  commands: [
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
