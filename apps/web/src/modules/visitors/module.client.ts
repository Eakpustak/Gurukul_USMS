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
    {
      path: '/visitors/passes',
      title: 'Gate passes',
      permission: VISITORS_PERMISSIONS.passRead,
      component: () => import('./routes/PassesPage'),
    },
  ],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'visitors.passes',
      label: 'Gate passes',
      to: '/visitors/passes',
      permission: VISITORS_PERMISSIONS.passRead,
      quick: { order: 18, label: 'Gate passes', icon: 'shield-check' },
    },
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
      quick: { order: 16, label: 'Check in a visitor', icon: 'door', desk: true },
    },
  ],
});
