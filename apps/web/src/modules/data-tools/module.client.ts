import { DATA_TOOLS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

/** No sidebar entry: import is a sub-page of Students (Students → Import). */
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
  ],
  widgets: {},
  commands: [
    {
      id: 'data-tools.import-students',
      label: 'Import students from Excel',
      to: '/students/import',
      permission: DATA_TOOLS_PERMISSIONS.importCreate,
    },
  ],
});
