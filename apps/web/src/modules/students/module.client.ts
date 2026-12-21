import { STUDENTS_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'students',
  nav: [
    {
      label: 'Students',
      icon: 'graduation-cap',
      to: '/students',
      permission: STUDENTS_PERMISSIONS.studentRead,
    },
  ],
  routes: [
    {
      path: '/family',
      title: 'My children',
      permission: STUDENTS_PERMISSIONS.childRead,
      component: () => import('./routes/FamilyPage'),
    },
    {
      // One card of the parent home on its own page: the phone bar opens these (#87).
      path: '/family/$card',
      title: 'My children',
      permission: STUDENTS_PERMISSIONS.childRead,
      component: () => import('./routes/FamilyCardPage'),
    },
    {
      path: '/students',
      title: 'Students',
      permission: STUDENTS_PERMISSIONS.studentRead,
      component: () => import('./routes/StudentsPage'),
    },
    {
      path: '/students/new',
      title: 'Admit a student',
      permission: STUDENTS_PERMISSIONS.studentManage,
      component: () => import('./routes/AdmitPage'),
    },
    {
      path: '/students/promote',
      title: 'Promote students',
      permission: STUDENTS_PERMISSIONS.studentManage,
      component: () => import('./routes/PromotePage'),
    },
    {
      path: '/students/id-cards',
      title: 'ID cards',
      permission: STUDENTS_PERMISSIONS.studentManage,
      component: () => import('./routes/IdCardsPage'),
    },
    {
      path: '/students/corrections',
      title: 'Correction requests',
      permission: STUDENTS_PERMISSIONS.studentRead,
      component: () => import('./routes/CorrectionsPage'),
    },
    {
      path: '/students/$id',
      title: 'Student',
      permission: STUDENTS_PERMISSIONS.studentRead,
      component: () => import('./routes/StudentPage'),
    },
  ],
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'students.corrections',
      label: 'Review correction requests',
      to: '/students/corrections',
      permission: STUDENTS_PERMISSIONS.correctionReview,
    },
    {
      id: 'students.admit',
      label: 'Admit a student',
      to: '/students/new',
      permission: STUDENTS_PERMISSIONS.studentManage,
      quick: { order: 14, label: 'Admit a student', icon: 'user-plus' },
    },
    {
      id: 'students.promote',
      label: 'Promote students to next year',
      to: '/students/promote',
      permission: STUDENTS_PERMISSIONS.studentManage,
    },
    {
      id: 'students.id-cards',
      label: 'Print ID cards',
      to: '/students/id-cards',
      permission: STUDENTS_PERMISSIONS.studentManage,
    },
    {
      id: 'students.list',
      label: 'Find a student',
      to: '/students',
      permission: STUDENTS_PERMISSIONS.studentRead,
    },
  ],
});
