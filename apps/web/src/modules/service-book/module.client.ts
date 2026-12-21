import { SERVICE_BOOK_PERMISSIONS as P } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'service-book',
  nav: [
    { label: 'Service books', icon: 'book-user', to: '/service-book', permission: P.read },
    {
      label: 'My service book',
      icon: 'book-user',
      to: '/service-book/me',
      permission: P.own,
      own: true,
    },
  ],
  routes: [
    {
      path: '/service-book',
      title: 'Service books',
      permission: P.read,
      component: () => import('./routes/ServiceBooksPage'),
    },
    {
      path: '/service-book/me',
      title: 'My service book',
      permission: P.own,
      component: () => import('./routes/MyServiceBookPage'),
    },
  ],
  widgets: {},
  commands: [
    { id: 'service-book.list', label: 'Service books', to: '/service-book', permission: P.read },
    { id: 'service-book.me', label: 'My service book', to: '/service-book/me', permission: P.own },
  ],
});
