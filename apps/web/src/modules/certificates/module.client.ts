import { CERTIFICATES_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'certificates',
  nav: [
    {
      label: 'Certificates',
      icon: 'award',
      to: '/certificates',
      permission: CERTIFICATES_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/certificates',
      title: 'Certificates',
      permission: CERTIFICATES_PERMISSIONS.read,
      component: () => import('./routes/CertificatesPage'),
    },
    {
      path: '/certificates/$id/print',
      title: 'Print certificate',
      permission: CERTIFICATES_PERMISSIONS.read,
      component: () => import('./routes/CertificatePrintPage'),
    },
  ],
  publicRoutes: [{ path: '/verify/$code', component: () => import('./routes/VerifyPage') }],
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'certificates.register',
      label: 'Certificates',
      to: '/certificates',
      permission: CERTIFICATES_PERMISSIONS.read,
    },
  ],
});
