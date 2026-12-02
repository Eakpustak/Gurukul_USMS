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
  commands: [
    {
      id: 'exams.list',
      label: 'Exams and date sheets',
      to: '/exams',
      permission: EXAMS_PERMISSIONS.examRead,
    },
  ],
});
