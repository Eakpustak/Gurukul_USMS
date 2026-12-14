import { HEALTH_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

// Pages live under /student-health: /health is the API's liveness check.
export default defineClientModule({
  key: 'health',
  nav: [
    {
      label: 'Health',
      icon: 'heart-pulse',
      to: '/student-health',
      permission: HEALTH_PERMISSIONS.alertRead,
    },
  ],
  routes: [
    {
      path: '/student-health',
      title: 'Health alerts',
      permission: HEALTH_PERMISSIONS.alertRead,
      component: () => import('./routes/HealthAlertsPage'),
    },
    {
      path: '/student-health/suggestions',
      title: 'Parent suggestions',
      permission: HEALTH_PERMISSIONS.suggestionReview,
      component: () => import('./routes/SuggestionsPage'),
    },
  ],
  childCards: {
    'health.child': {
      order: 60,
      permission: HEALTH_PERMISSIONS.childRead,
      component: () => import('./ChildHealthCard'),
    },
  },
  widgets: {},
  studentPanels: {
    'health.profile': {
      order: 30,
      permission: HEALTH_PERMISSIONS.alertRead,
      component: () => import('./HealthPanel'),
    },
  },
  commands: [
    {
      id: 'health.suggestions',
      label: 'Parent suggestions (health)',
      to: '/student-health/suggestions',
      permission: HEALTH_PERMISSIONS.suggestionReview,
    },
    {
      id: 'health.alerts',
      label: 'Health alerts',
      to: '/student-health',
      permission: HEALTH_PERMISSIONS.alertRead,
    },
  ],
});
