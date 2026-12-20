import { PRIVACY_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'privacy',
  nav: [{ label: 'Privacy', icon: 'shield-check', to: '/privacy', permission: P.read }],
  routes: [
    {
      path: '/privacy',
      title: 'Consents',
      permission: P.read,
      component: () => import('./routes/ConsentsPage'),
    },
    {
      path: '/privacy/notice',
      title: 'Privacy notice',
      permission: P.read,
      component: () => import('./routes/NoticePage'),
    },
    {
      path: '/privacy/requests',
      title: 'Privacy requests',
      permission: P.request,
      component: () => import('./routes/RequestsPage'),
    },
    {
      path: '/privacy/requests/$requestId',
      title: 'Data copy',
      permission: P.decide,
      component: () => import('./routes/CopyPage'),
    },
  ],
  childCards: {
    'privacy.consent': {
      order: 5,
      permission: P.childConsent,
      component: () => import('./ChildConsentCard'),
    },
  },
  studentPanels: {
    'privacy.consents': {
      order: 80,
      permission: P.read,
      component: () => import('./ConsentsPanel'),
    },
  },
  widgets: {},
  dashboard: () => import('./dashboard'),
  commands: [
    { id: 'privacy.consents', label: 'Consents', to: '/privacy', permission: P.read },
    { id: 'privacy.notice', label: 'Privacy notice', to: '/privacy/notice', permission: P.read },
    {
      id: 'privacy.requests',
      label: 'Privacy requests',
      to: '/privacy/requests',
      permission: P.request,
    },
  ],
});
