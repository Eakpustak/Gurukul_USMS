import { STUDENTS_PERMISSIONS as P } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, waitingFor, type ModuleDashboard } from '../../app/module-kit';
import { studentsKey } from './api';

export const dashboard: ModuleDashboard = {
  waiting: [
    waitingFor({
      order: 60,
      permission: P.correctionReview,
      queryKey: [...studentsKey, 'corrections', { status: 'pending' }],
      load: () =>
        unwrap(
          api.GET('/api/v1/students/corrections', { params: { query: { status: 'pending' } } }),
        ),
      rows: (d) => [
        {
          count: d.data.length,
          label: d.data.length === 1 ? 'student detail to correct' : 'student details to correct',
          to: '/students/corrections',
        },
      ],
    }),
  ],
  numbers: [
    dashboardNumber({
      id: 'students.count',
      order: 10,
      title: 'Students',
      icon: 'graduation-cap',
      permission: P.studentRead,
      to: '/students',
      queryKey: [...studentsKey, 'count'],
      load: () =>
        unwrap(
          api.GET('/api/v1/students', {
            params: { query: { page: 1, pageSize: 1, status: 'active' } },
          }),
        ),
      // A teacher sees their own class, the office the whole school.
      show: (d) => ({
        value: d.total,
        hint:
          d.scope.kind === 'own-class'
            ? d.scope.sections.length
              ? `in ${d.scope.sections.map((s) => s.label).join(', ')}`
              : 'No class assigned to you yet'
            : `active${d.year ? ` in ${d.year.label}` : ''}`,
      }),
    }),
  ],
};
