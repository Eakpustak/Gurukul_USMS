import { TRANSPORT_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'transport',
  nav: [
    {
      label: 'Transport',
      icon: 'bus',
      to: '/transport',
      permission: TRANSPORT_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/transport',
      title: 'Transport',
      permission: TRANSPORT_PERMISSIONS.read,
      component: () => import('./routes/TransportPage'),
    },
    {
      path: '/transport/riders',
      title: 'Transport riders',
      permission: TRANSPORT_PERMISSIONS.read,
      component: () => import('./routes/RidersPage'),
    },
  ],
  widgets: {},
  childCards: {
    'transport.child': {
      order: 12,
      permission: TRANSPORT_PERMISSIONS.childRead,
      component: () => import('./ChildTransportCard'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'transport.routes',
      label: 'Transport routes',
      to: '/transport',
      permission: TRANSPORT_PERMISSIONS.read,
      quick: {
        order: 44,
        label: 'Bus routes',
        icon: 'bus',
        desk: true,
        permission: TRANSPORT_PERMISSIONS.manage,
      },
    },
    {
      id: 'transport.riders',
      label: 'Transport riders',
      to: '/transport/riders',
      permission: TRANSPORT_PERMISSIONS.read,
      quick: {
        order: 46,
        label: 'Students on the bus',
        icon: 'bus',
        desk: true,
        permission: TRANSPORT_PERMISSIONS.manage,
      },
    },
  ],
});
