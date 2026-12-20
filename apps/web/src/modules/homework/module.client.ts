import { HOMEWORK_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'homework',
  nav: [
    {
      label: 'Homework',
      icon: 'notebook-pen',
      to: '/homework',
      permission: HOMEWORK_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/homework',
      title: 'Homework',
      permission: HOMEWORK_PERMISSIONS.read,
      component: () => import('./routes/HomeworkPage'),
    },
  ],
  widgets: {},
  childCards: {
    'homework.child': {
      order: 25,
      tab: { group: 'classwork', label: 'Homework' },
      quick: { label: 'Homework', icon: 'clipboard-list' },
      permission: HOMEWORK_PERMISSIONS.childRead,
      component: () => import('./ChildHomeworkCard'),
    },
  },
  commands: [
    {
      id: 'homework.list',
      label: 'Homework',
      to: '/homework',
      permission: HOMEWORK_PERMISSIONS.read,
    },
  ],
});
