import { defineModule } from '@usms/module-kit';
import { DIARY_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { diaryRoutes } from './routes/diary.routes.js';

export default defineModule<PlatformContext>({
  key: 'diary',
  name: 'Class diary',
  description:
    'A page a day per section: classwork, reminders and remarks; parents see it once published.',
  version: '0.2.0',
  group: 'academics',
  icon: 'book-open-text',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'staff', 'core.settings', 'core.notifications', 'core.rbac'],
  // Homework set that day shows on the page while the Homework module is on.
  optionalWith: ['homework'],
  pages: 1,
  permissions: [
    { key: DIARY_PERMISSIONS.read, description: 'See the class diary (teachers: own sections)' },
    {
      key: DIARY_PERMISSIONS.write,
      description: 'Write diary lines (teachers: own subject; class teacher: own section)',
    },
    {
      key: DIARY_PERMISSIONS.publish,
      description: 'Publish a day’s diary to parents (teachers: class teacher of the section)',
    },
    { key: DIARY_PERMISSIONS.childRead, description: "See your own child's class diary (parents)" },
    {
      key: DIARY_PERMISSIONS.acknowledge,
      description: "Confirm you've seen your own child's class diary (parents)",
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/diary/options' } },
  routes: diaryRoutes,
});
