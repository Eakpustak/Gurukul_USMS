import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, type ModuleDashboard } from '../../app/module-kit';
import { booksKey } from './api';

const loans = () =>
  unwrap(
    api.GET('/api/v1/library-books/loans', {
      params: { query: { view: 'out', page: 1, pageSize: 1 } },
    }),
  );

export const dashboard: ModuleDashboard = {
  waiting: [],
  numbers: [
    dashboardNumber({
      id: 'library-books.out',
      order: 65,
      title: 'Books out',
      icon: 'library-big',
      permission: P.loanManage,
      desk: true,
      to: '/library-books/loans',
      queryKey: [...booksKey, 'loans', 'counts'],
      load: loans,
      show: (d) => ({ value: d.counts.out, hint: 'with students and staff' }),
    }),
    dashboardNumber({
      id: 'library-books.overdue',
      order: 66,
      title: 'Overdue books',
      icon: 'calendar-clock',
      permission: P.loanManage,
      desk: true,
      to: '/library-books/loans?view=overdue',
      queryKey: [...booksKey, 'loans', 'counts'],
      load: loans,
      show: (d) => ({ value: d.counts.overdue, hint: 'past their return date' }),
    }),
  ],
};
