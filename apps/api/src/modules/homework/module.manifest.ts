import { defineModule } from '@usms/module-kit';
import { HOMEWORK_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { homeworkRoutes } from './routes/homework.routes.js';

export default defineModule<PlatformContext>({
  key: 'homework',
  name: 'Homework',
  description: 'Teachers set homework per section and subject; parents see it in the parent app.',
  version: '0.4.0',
  group: 'academics',
  icon: 'notebook-pen',
  defaultEnabled: false,
  dependsOn: [
    'academics',
    'students',
    'staff',
    'core.settings',
    'core.files',
    'core.notifications',
    'core.rbac',
  ],
  // Library resources can be linked to homework while the Library module is on.
  optionalWith: ['library'],
  pages: 1,
  permissions: [
    { key: HOMEWORK_PERMISSIONS.read, description: 'See homework (teachers: their own sections)' },
    {
      key: HOMEWORK_PERMISSIONS.manage,
      description: 'Set, change and remove homework (teachers: own subject or own class)',
    },
    { key: HOMEWORK_PERMISSIONS.childRead, description: "See your own child's homework (parents)" },
    {
      key: HOMEWORK_PERMISSIONS.handIn,
      description: "Hand in your own child's homework (parents)",
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/homework/options' } },
  routes: homeworkRoutes,
});
