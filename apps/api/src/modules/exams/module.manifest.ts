import { defineModule } from '@usms/module-kit';
import { EXAMS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { examsRoutes } from './routes/exams.routes.js';

export default defineModule<PlatformContext>({
  key: 'exams',
  name: 'Exams & Results',
  description:
    "The year's exams and each class's date sheet; marks, results and report cards follow.",
  version: '0.2.0',
  group: 'academics',
  icon: 'clipboard-list',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings'],
  pages: 3,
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
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/exams' } },
  routes: examsRoutes,
});
