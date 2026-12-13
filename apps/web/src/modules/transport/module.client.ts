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
  commands: [
    {
      id: 'transport.routes',
      label: 'Transport routes',
      to: '/transport',
      permission: TRANSPORT_PERMISSIONS.read,
    },
    {
      id: 'transport.riders',
      label: 'Transport riders',
      to: '/transport/riders',
      permission: TRANSPORT_PERMISSIONS.read,
    },
  ],
});
