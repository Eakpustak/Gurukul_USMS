import { defineModule } from '@usms/module-kit';
import { EXAMS_FLAGS, EXAMS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { examsRoutes } from './routes/exams.routes.js';

export default defineModule<PlatformContext>({
  key: 'exams',
  name: 'Exams & Results',
  description:
    "The year's exams and each class's date sheet; marks, results and report cards follow.",
  version: '0.11.0',
  group: 'academics',
  icon: 'clipboard-list',
  defaultEnabled: false,
  dependsOn: [
    'academics',
    'students',
    'attendance',
    'core.settings',
    'core.notifications',
    'core.files',
  ],
  pages: 6,
  permissions: [
    { key: EXAMS_PERMISSIONS.examRead, description: 'See exams and date sheets' },
    {
      key: EXAMS_PERMISSIONS.examManage,
      description: 'Add, change and remove exams and date sheets',
    },
    {
      key: EXAMS_PERMISSIONS.closedDayOverride,
      description: 'Put a paper on a day the school is closed, with a reason',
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
    {
      key: EXAMS_PERMISSIONS.resultsPublish,
      description: 'Publish results for a class once its marks are locked, unpublish them',
    },
    {
      key: EXAMS_PERMISSIONS.hallTicketPrint,
      description: 'Print hall tickets for an exam (own-class: your sections)',
    },
    {
      key: EXAMS_PERMISSIONS.reportCardPrint,
      description:
        "Print report cards of published classes (own-class: sections you're class teacher of)",
    },
    {
      key: EXAMS_PERMISSIONS.reportCardManage,
      description: 'Choose what the report card shows; set the logo and principal signature',
    },
    {
      key: EXAMS_PERMISSIONS.remarksWrite,
      description:
        'Write class teacher remarks and co-scholastic grades for report cards (own-class: your sections)',
    },
    {
      key: EXAMS_PERMISSIONS.childRead,
      description: "Parents: their own children's published results",
    },
  ],
  flags: [
    {
      key: EXAMS_FLAGS.parentResults,
      default: false,
      description: 'Parents see published results in the app and are told when they come out',
    },
    {
      key: EXAMS_FLAGS.parentHallTickets,
      default: false,
      description: "Parents download their child's hall tickets for exams not over yet",
    },
  ],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/exams' } },
  routes: examsRoutes,
});
