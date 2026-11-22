import { STAFF_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'staff',
  nav: [{ label: 'Staff', icon: 'id-card', to: '/staff', permission: STAFF_PERMISSIONS.staffRead }],
  routes: [
    {
      path: '/staff',
      title: 'Staff',
      permission: STAFF_PERMISSIONS.staffRead,
      component: () => import('./routes/StaffListPage'),
    },
    {
      path: '/staff/$id',
      title: 'Staff member',
      permission: STAFF_PERMISSIONS.staffRead,
      component: () => import('./routes/StaffProfilePage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'staff.list',
      label: 'Find a staff member',
      to: '/staff',
      permission: STAFF_PERMISSIONS.staffRead,
    },
  ],
});
