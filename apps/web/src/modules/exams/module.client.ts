import { EXAMS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'exams',
  nav: [
    {
      label: 'Exams',
      icon: 'clipboard-list',
      to: '/exams',
      permission: EXAMS_PERMISSIONS.examRead,
    },
  ],
  routes: [
    {
      path: '/exams',
      title: 'Exams',
      permission: EXAMS_PERMISSIONS.examRead,
      component: () => import('./routes/ExamsPage'),
    },
    {
      path: '/exams/grading',
      title: 'Grading',
      permission: EXAMS_PERMISSIONS.examRead,
      component: () => import('./routes/GradingPage'),
    },
    {
      path: '/exams/results',
      title: 'Results',
      permission: EXAMS_PERMISSIONS.examRead,
      component: () => import('./routes/ResultsPage'),
    },
    {
      path: '/exams/results/$resultId',
      title: 'Result sheet',
      permission: EXAMS_PERMISSIONS.resultsRead,
      component: () => import('./routes/ResultSheetPage'),
    },
    {
      path: '/exams/$id',
      title: 'Date sheet',
      permission: EXAMS_PERMISSIONS.examRead,
      component: () => import('./routes/DateSheetPage'),
    },
    {
      path: '/exams/$id/marks',
      title: 'Marks',
      permission: EXAMS_PERMISSIONS.marksEnter,
      component: () => import('./routes/MarksPage'),
    },
  ],
  widgets: {},
  childCards: {
    'exams.results': {
      order: 40,
      permission: EXAMS_PERMISSIONS.childRead,
      component: () => import('./ChildResultsCard'),
    },
    'exams.hall-tickets': {
      order: 39,
      permission: EXAMS_PERMISSIONS.childRead,
      component: () => import('./ChildHallTicketsCard'),
    },
  },
  commands: [
    {
      id: 'exams.list',
      label: 'Exams and date sheets',
      to: '/exams',
      permission: EXAMS_PERMISSIONS.examRead,
      quick: { order: 48, label: 'Exams', icon: 'clipboard-list' },
    },
    {
      id: 'exams.results',
      label: 'Exam results',
      to: '/exams/results',
      permission: EXAMS_PERMISSIONS.examRead,
    },
  ],
});
