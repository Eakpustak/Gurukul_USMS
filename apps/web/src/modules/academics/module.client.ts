import { ACADEMICS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'academics',
  nav: [
    {
      label: 'Classes',
      icon: 'school',
      to: '/classes',
      permission: ACADEMICS_PERMISSIONS.classRead,
    },
    {
      label: 'Subjects',
      icon: 'book-open',
      to: '/subjects',
      permission: ACADEMICS_PERMISSIONS.classRead,
    },
  ],
  routes: [
    {
      path: '/classes',
      title: 'Classes & sections',
      permission: ACADEMICS_PERMISSIONS.classRead,
      component: () => import('./routes/ClassesPage'),
    },
    {
      path: '/subjects',
      title: 'Subjects',
      permission: ACADEMICS_PERMISSIONS.classRead,
      component: () => import('./routes/SubjectsPage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'academics.classes',
      label: 'Set up classes and sections',
      to: '/classes',
      permission: ACADEMICS_PERMISSIONS.classManage,
    },
  ],
});
