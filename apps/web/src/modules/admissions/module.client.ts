import { ADMISSIONS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'admissions',
  nav: [
    {
      label: 'Admissions',
      icon: 'user-plus',
      to: '/admissions',
      permission: ADMISSIONS_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/admissions',
      title: 'Admissions',
      permission: ADMISSIONS_PERMISSIONS.read,
      component: () => import('./routes/AdmissionsPage'),
    },
  ],
  publicRoutes: [{ path: '/apply', component: () => import('./routes/ApplyPage') }],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'admissions.register',
      label: 'Admissions',
      to: '/admissions',
      permission: ADMISSIONS_PERMISSIONS.read,
    },
  ],
});
