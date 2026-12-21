import { LIBRARY_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'library',
  nav: [
    {
      label: 'Study material',
      icon: 'library-big',
      to: '/library',
      permission: LIBRARY_PERMISSIONS.read,
    },
  ],
  routes: [
    {
      path: '/library',
      title: 'Study material',
      permission: LIBRARY_PERMISSIONS.read,
      component: () => import('./routes/LibraryPage'),
    },
  ],
  widgets: {},
  childCards: {
    'library.child': {
      order: 35,
      fold: { label: 'Study material', icon: 'book-open' },
      permission: LIBRARY_PERMISSIONS.childRead,
      component: () => import('./ChildLibraryCard'),
    },
  },
  commands: [
    {
      id: 'library.list',
      label: 'Study material',
      to: '/library',
      permission: LIBRARY_PERMISSIONS.read,
    },
  ],
});
