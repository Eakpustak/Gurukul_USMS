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
    {
      path: '/student-health/visits',
      title: 'Sick room',
      permission: HEALTH_PERMISSIONS.visitRead,
      component: () => import('./routes/VisitsPage'),
    },
  ],
  childCards: {
    'health.child': {
      order: 60,
      fold: { label: 'Health', icon: 'heart-pulse' },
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
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'health.visit',
      label: 'Record a sick-room visit',
      to: '/student-health/visits?record=1',
      permission: HEALTH_PERMISSIONS.visitRecord,
      quick: { order: 24, label: 'Record a sick-room visit', icon: 'heart-pulse', desk: true },
    },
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
      quick: { order: 26, label: 'Health alerts', icon: 'clipboard-list', desk: true },
    },
  ],
});
