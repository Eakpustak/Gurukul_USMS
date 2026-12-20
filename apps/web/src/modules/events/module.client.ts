import { EVENTS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'events',
  nav: [
    {
      label: 'Events',
      icon: 'calendar-days',
      to: '/events',
      permission: EVENTS_PERMISSIONS.read,
      shortcut: 'g e',
    },
  ],
  routes: [
    {
      path: '/events',
      title: 'Events',
      permission: EVENTS_PERMISSIONS.read,
      component: () => import('./routes/EventsPage'),
    },
  ],
  childCards: {
    'events.upcoming': {
      order: 30,
      permission: EVENTS_PERMISSIONS.read,
      component: () => import('./ChildEventsCard'),
    },
  },
  widgets: {
    'events.coming-up': {
      title: 'Coming up',
      order: 50,
      permission: EVENTS_PERMISSIONS.read,
      link: { label: 'Calendar', to: '/events' },
      component: () => import('./UpcomingWidget'),
    },
  },
  commands: [
    {
      id: 'events.list',
      label: 'School events',
      to: '/events',
      permission: EVENTS_PERMISSIONS.read,
    },
  ],
});
