import { DATA_TOOLS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'data-tools',
  nav: [
    {
      label: 'Import',
      icon: 'upload',
      to: '/import',
      permission: DATA_TOOLS_PERMISSIONS.importCreate,
    },
  ],
  routes: [
    {
      path: '/import',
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
      to: '/import',
      permission: DATA_TOOLS_PERMISSIONS.importCreate,
    },
  ],
});
