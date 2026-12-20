import { DIARY_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'diary',
  nav: [
    {
      label: 'Class diary',
      icon: 'book-open-text',
      to: '/diary',
      permission: DIARY_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/diary',
      title: 'Class diary',
      permission: DIARY_PERMISSIONS.read,
      component: () => import('./routes/DiaryPage'),
    },
  ],
  widgets: {},
  childCards: {
    'diary.child': {
      order: 22,
      tab: { group: 'classwork', label: 'Diary' },
      quick: { label: 'Diary', icon: 'notebook-pen' },
      permission: DIARY_PERMISSIONS.childRead,
      component: () => import('./ChildDiaryCard'),
    },
  },
  commands: [
    {
      id: 'diary.page',
      label: 'Class diary',
      to: '/diary',
      permission: DIARY_PERMISSIONS.read,
    },
  ],
});
