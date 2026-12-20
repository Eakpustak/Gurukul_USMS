import { HOSTEL_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'hostel',
  nav: [{ label: 'Hostel', icon: 'bed-double', to: '/hostel', permission: P.setupRead }],
  routes: [
    {
      path: '/hostel',
      title: 'Hostel',
      permission: P.setupRead,
      component: () => import('./routes/RoomsPage'),
    },
    {
      path: '/hostel/boarders',
      title: 'Boarders',
      permission: P.stayRead,
      component: () => import('./routes/BoardersPage'),
    },
    {
      path: '/hostel/roll-call',
      title: 'Night roll-call',
      permission: P.rollCallRead,
      component: () => import('./routes/RollCallPage'),
    },
    {
      path: '/hostel/outings',
      title: 'Hostel outings',
      permission: P.outingRead,
      component: () => import('./routes/OutingsPage'),
    },
  ],
  widgets: {},
  childCards: {
    'hostel.child': {
      order: 14,
      permission: P.childRead,
      component: () => import('./ChildHostelCard'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    { id: 'hostel.rooms', label: 'Hostel rooms and beds', to: '/hostel', permission: P.setupRead },
    {
      id: 'hostel.roll-call',
      label: 'Hostel night roll-call',
      to: '/hostel/roll-call',
      permission: P.rollCallTake,
      quick: { order: 28, label: 'Night roll-call', icon: 'bed-double', desk: true },
    },
    {
      id: 'hostel.outings',
      label: 'Hostel outings',
      to: '/hostel/outings',
      permission: P.outingRead,
      quick: { order: 30, label: 'Outings', icon: 'house', desk: true },
    },
  ],
});
