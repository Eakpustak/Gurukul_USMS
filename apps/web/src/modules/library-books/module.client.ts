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
      path: '/library-books/desk',
      title: 'Issue desk',
      permission: P.loanManage,
      component: () => import('./routes/DeskPage'),
    },
    {
      path: '/library-books/loans',
      title: 'Books out',
      permission: P.loanRead,
      component: () => import('./routes/LoansPage'),
    },
    {
      path: '/library-books/labels',
      title: 'Barcode labels',
      permission: P.catalogManage,
      component: () => import('./routes/LabelsPage'),
    },
    {
      path: '/library-books/$titleId',
      title: 'Book',
      permission: P.catalogRead,
      component: () => import('./routes/BookPage'),
    },
  ],
  widgets: {},
  childCards: {
    'library-books.child': {
      order: 36,
      fold: { label: 'Library books', icon: 'library-big' },
      permission: P.childRead,
      component: () => import('./ChildBooksCard'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'library-books.desk',
      label: 'Library issue desk',
      to: '/library-books/desk',
      permission: P.loanManage,
      quick: { order: 20, label: 'Issue or return a book', icon: 'library-big', desk: true },
    },
    {
      id: 'library-books.overdue',
      label: 'Overdue library books',
      to: '/library-books/loans?view=overdue',
      permission: P.loanRead,
    },
    {
      id: 'library-books.catalog',
      label: 'Library books',
      to: '/library-books',
      permission: P.catalogRead,
    },
    {
      id: 'library-books.labels',
      label: 'Barcode labels for library books',
      to: '/library-books/labels',
      permission: P.catalogManage,
    },
    {
      id: 'library-books.add',
      label: 'Add a library book',
      to: '/library-books?add=1',
      permission: P.catalogManage,
      quick: { order: 22, label: 'Add a book', icon: 'book-open', desk: true },
    },
  ],
});
