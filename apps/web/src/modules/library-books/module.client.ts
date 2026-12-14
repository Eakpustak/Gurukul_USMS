import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'library-books',
  nav: [
    { label: 'Library books', icon: 'book-copy', to: '/library-books', permission: P.catalogRead },
  ],
  routes: [
    {
      path: '/library-books',
      title: 'Library books',
      permission: P.catalogRead,
      component: () => import('./routes/CatalogPage'),
    },
    {
      path: '/library-books/$titleId',
      title: 'Book',
      permission: P.catalogRead,
      component: () => import('./routes/BookPage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'library-books.catalog',
      label: 'Library books',
      to: '/library-books',
      permission: P.catalogRead,
    },
    {
      id: 'library-books.add',
      label: 'Add a library book',
      to: '/library-books?add=1',
      permission: P.catalogManage,
    },
  ],
});
