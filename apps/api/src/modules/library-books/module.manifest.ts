import { defineModule } from '@usms/module-kit';
import { LIBRARY_BOOKS_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { libraryBooksRoutes } from './routes/library-books.routes.js';

export default defineModule<PlatformContext>({
  key: 'library-books',
  name: 'Library books',
  description:
    'The school’s physical library: a catalogue of books and copies with accession numbers, and the issue desk for students and staff, kept by the Librarian.',
  version: '0.5.0',
  group: 'campus',
  icon: 'book-copy',
  defaultEnabled: false,
  dependsOn: ['students', 'staff', 'academics', 'core.settings', 'core.rbac', 'core.notifications'],
  optionalWith: ['fees'],
  pages: 3,
  permissions: [
    { key: P.catalogRead, description: 'Search the library catalogue' },
    { key: P.catalogManage, description: 'Add and change books and copies, withdraw copies' },
    { key: P.loanRead, description: 'See who has which book and the overdue list' },
    { key: P.loanManage, description: 'Issue, take back and renew books' },
    { key: P.settingsManage, description: 'Change the loan rules' },
    { key: P.fineWaive, description: 'Waive a late fine at return' },
    { key: P.chargeWaive, description: 'Waive the charge for a lost or damaged book' },
    { key: P.childRead, description: 'Parents: see their child’s library books' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/library-books/titles' } },
  routes: libraryBooksRoutes,
});
