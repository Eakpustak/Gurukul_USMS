import { defineModule } from '@usms/module-kit';
import { STUDENTS_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { studentsRoutes } from './routes/students.routes.js';

export default defineModule<PlatformContext>({
  key: 'students',
  name: 'Students',
  description: 'Admissions, student profiles, guardians and which section each student is in.',
  version: '0.1.0',
  group: 'lifecycle',
  icon: 'graduation-cap',
  // The register is the heart of the school; on by default like academics.
  defaultEnabled: true,
  dependsOn: ['academics', 'core.settings', 'core.files'],
  pages: 3,
  permissions: [
    { key: STUDENTS_PERMISSIONS.studentRead, description: 'View students and their guardians' },
    {
      key: STUDENTS_PERMISSIONS.studentManage,
      description: 'Admit students, edit profiles and guardians, move sections',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: ['students.student.admitted'], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/students' } },
  routes: studentsRoutes,
});
