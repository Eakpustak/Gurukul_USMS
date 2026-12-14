import { defineModule } from '@usms/module-kit';
import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { libraryBooksRoutes } from './routes/library-books.routes.js';

export default defineModule<PlatformContext>({
  key: 'library-books',
  name: 'Library books',
  description:
    'The school’s physical library: a catalogue of books and their copies with accession numbers, kept by the Librarian.',
  version: '0.1.0',
  group: 'campus',
  icon: 'book-copy',
  defaultEnabled: false,
  dependsOn: ['students', 'staff', 'academics', 'core.settings', 'core.rbac'],
  pages: 1,
  permissions: [
    { key: P.catalogRead, description: 'Search the library catalogue' },
    { key: P.catalogManage, description: 'Add and change books and copies, withdraw copies' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/library-books/titles' } },
  routes: libraryBooksRoutes,
});
