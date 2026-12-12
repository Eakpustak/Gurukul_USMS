import { RTE_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'rte',
  nav: [{ label: 'RTE', icon: 'heart-handshake', to: '/rte', permission: RTE_PERMISSIONS.read }],
  routes: [
    {
      path: '/rte',
      title: 'RTE students',
      permission: RTE_PERMISSIONS.read,
      component: () => import('./routes/RtePage'),
    },
  ],
  widgets: {},
  commands: [
    { id: 'rte.register', label: 'RTE students', to: '/rte', permission: RTE_PERMISSIONS.read },
  ],
});
