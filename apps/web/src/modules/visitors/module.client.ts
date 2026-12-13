import { VISITORS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'visitors',
  nav: [
    { label: 'Visitors', icon: 'door', to: '/visitors', permission: VISITORS_PERMISSIONS.read },
  ],
  routes: [
    {
      path: '/visitors',
      title: 'Visitors',
      permission: VISITORS_PERMISSIONS.read,
      component: () => import('./routes/VisitorsPage'),
    },
    {
      path: '/visitors/pickup',
      title: 'Pickup lists',
      permission: VISITORS_PERMISSIONS.pickupRead,
      component: () => import('./routes/PickupPage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'visitors.pickup',
      label: 'Pickup lists',
      to: '/visitors/pickup',
      permission: VISITORS_PERMISSIONS.pickupRead,
    },
    {
      id: 'visitors.register',
      label: 'Visitors',
      to: '/visitors',
      permission: VISITORS_PERMISSIONS.read,
    },
    {
      id: 'visitors.check-in',
      label: 'Check in a visitor',
      to: '/visitors?checkin=1',
      permission: VISITORS_PERMISSIONS.record,
    },
  ],
});
