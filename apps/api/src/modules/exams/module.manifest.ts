import { defineModule } from '@usms/module-kit';
import { EXAMS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { examsRoutes } from './routes/exams.routes.js';

export default defineModule<PlatformContext>({
  key: 'exams',
  name: 'Exams & Results',
  description:
    "The year's exams and each class's date sheet; marks, results and report cards follow.",
  version: '0.5.0',
  group: 'academics',
  icon: 'clipboard-list',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings', 'core.notifications'],
  pages: 6,
  permissions: [
    { key: EXAMS_PERMISSIONS.examRead, description: 'See exams and date sheets' },
    {
      key: EXAMS_PERMISSIONS.examManage,
      description: 'Add, change and remove exams and date sheets',
    },
    {
      key: EXAMS_PERMISSIONS.marksEnter,
      description: 'Enter marks (own-class: subjects and sections taught)',
    },
    {
      key: EXAMS_PERMISSIONS.marksCheck,
      description: "Check submitted marks (own-class: sections you're class teacher of)",
    },
    {
      key: EXAMS_PERMISSIONS.marksLock,
      description: 'Lock checked marks, send them back, unlock locked ones',
    },
    {
      key: EXAMS_PERMISSIONS.resultsRead,
      description:
        "See results worked out from marks (own-class: sections you're class teacher of)",
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/exams' } },
  routes: examsRoutes,
});
