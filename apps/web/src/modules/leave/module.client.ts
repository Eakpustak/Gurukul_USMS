import { STAFF_LEAVE_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'leave',
  nav: [
    {
      label: 'Staff leave',
      icon: 'plane',
      to: '/leave',
      permission: STAFF_LEAVE_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/leave',
      title: 'Staff leave',
      permission: STAFF_LEAVE_PERMISSIONS.read,
      component: () => import('./routes/LeavePage'),
    },
  ],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'leave.page',
      label: 'Staff leave',
      to: '/leave',
      permission: STAFF_LEAVE_PERMISSIONS.read,
    },
    {
      id: 'leave.requests',
      label: 'Leave requests to decide',
      to: '/leave?tab=requests',
      permission: STAFF_LEAVE_PERMISSIONS.approve,
    },
  ],
});
