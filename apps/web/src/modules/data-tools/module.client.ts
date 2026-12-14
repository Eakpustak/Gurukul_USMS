import { DATA_TOOLS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

/** No sidebar entry: imports are sub-pages (Students → Import, Staff → Import). */
export default defineClientModule({
  key: 'data-tools',
  nav: [],
  routes: [
    {
      path: '/students/import',
      title: 'Import students',
      permission: DATA_TOOLS_PERMISSIONS.jobRead,
      component: () => import('./routes/ImportPage'),
    },
    {
      path: '/fees/opening-balances/import',
      title: 'Import opening balances',
      permission: DATA_TOOLS_PERMISSIONS.jobRead,
      component: () => import('./routes/OpeningImportPage'),
    },
    {
      path: '/library-books/import',
      title: 'Import library books',
      permission: DATA_TOOLS_PERMISSIONS.jobRead,
      component: () => import('./routes/BooksImportPage'),
    },
    {
      path: '/staff/import',
      title: 'Import staff',
      permission: DATA_TOOLS_PERMISSIONS.jobRead,
      component: () => import('./routes/StaffImportPage'),
    },
  ],
  widgets: {},
  commands: [
    {
      id: 'data-tools.import-students',
      label: 'Import students from Excel',
      to: '/students/import',
      permission: DATA_TOOLS_PERMISSIONS.importCreate,
    },
    {
      id: 'data-tools.import-staff',
      label: 'Import staff from Excel',
      to: '/staff/import',
      permission: DATA_TOOLS_PERMISSIONS.importCreate,
    },
  ],
});
