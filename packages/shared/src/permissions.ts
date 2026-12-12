/**
 * Permission keys follow `module:resource:action` (RBAC.md §1).
 * Core permissions live here; module permissions are declared in each module manifest
 * and synced into the `permissions` table at boot.
 */
export const CORE_PERMISSIONS = {
  moduleRead: 'system:module:read',
  moduleManage: 'system:module:manage',
  flagManage: 'system:flag:manage',
  roleRead: 'rbac:role:read',
  roleManage: 'rbac:role:manage',
  userRead: 'rbac:user:read',
  auditRead: 'audit:log:read',
  profileRead: 'settings:profile:read',
  profileManage: 'settings:profile:manage',
  yearRead: 'settings:year:read',
  yearManage: 'settings:year:manage',
  calendarRead: 'settings:calendar:read',
  calendarManage: 'settings:calendar:manage',
  /** How parents may sign in (security setting; Super Admin by default). */
  signInManage: 'auth:sign-in:manage',
} as const;
export type CorePermission = (typeof CORE_PERMISSIONS)[keyof typeof CORE_PERMISSIONS];

/** Roles of the parent and student portals; every other role is staff. */
export const PORTAL_ROLES = ['parent', 'student'] as const;
export const isStaffRole = (key: string) => !(PORTAL_ROLES as readonly string[]).includes(key);

export const SCOPES = ['all', 'own-class', 'own-children', 'own-record'] as const;
export type Scope = (typeof SCOPES)[number];

export const ROLE_KEYS = [
  'super_admin',
  'principal',
  'admin_staff',
  'accountant',
  'teacher',
  'class_teacher',
  'parent',
  'student',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const PERMISSION_KEY_RE = /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;

export interface SystemRoleSeed {
  key: RoleKey;
  name: string;
  description: string;
  /** `*` = every permission, including ones added later (Super Admin only). */
  grants: ReadonlyArray<{ permission: string; scope: Scope }> | '*';
}

import { ACADEMICS_PERMISSIONS } from './schemas/academics.js';
import { STUDENTS_PERMISSIONS } from './schemas/students.js';
import { DATA_TOOLS_PERMISSIONS } from './schemas/data-tools.js';
import { STAFF_PERMISSIONS } from './schemas/staff.js';
import { ATTENDANCE_PERMISSIONS } from './schemas/attendance.js';
import { COMMUNICATION_PERMISSIONS } from './schemas/communication.js';
import { EVENTS_PERMISSIONS } from './schemas/events.js';
import { FEES_PERMISSIONS } from './schemas/fees.js';
import { EXAMS_PERMISSIONS } from './schemas/exams.js';
import { TIMETABLE_PERMISSIONS } from './schemas/timetable.js';
import { HOMEWORK_PERMISSIONS } from './schemas/homework.js';
import { LIBRARY_PERMISSIONS } from './schemas/library.js';
import { ADMISSIONS_PERMISSIONS } from './schemas/admissions.js';
import { CERTIFICATES_PERMISSIONS } from './schemas/certificates.js';
import { RTE_PERMISSIONS } from './schemas/rte.js';
import { DIARY_PERMISSIONS } from './schemas/diary.js';
import { STAFF_LEAVE_PERMISSIONS } from './schemas/leave.js';

const all = (permission: string) => ({ permission, scope: 'all' as const });
const ownRecord = (permission: string) => ({ permission, scope: 'own-record' as const });
const ownClass = (permission: string) => ({ permission, scope: 'own-class' as const });

/**
 * Machine-readable starter matrix (RBAC.md §3) — seed defaults, editable afterwards.
 * Only core permissions are mapped in Phase 0; modules add their own as they arrive.
 */
export const SYSTEM_ROLES: readonly SystemRoleSeed[] = [
  {
    key: 'super_admin',
    name: 'Super Admin',
    description: 'Platform owner: modules, roles, settings, audit, backups.',
    grants: '*',
  },
  {
    key: 'principal',
    name: 'Principal',
    description: 'Reads everything, approves, dashboards. No destructive config.',
    grants: [
      all(CORE_PERMISSIONS.moduleRead),
      all(CORE_PERMISSIONS.roleRead),
      all(CORE_PERMISSIONS.userRead),
      all(CORE_PERMISSIONS.auditRead),
      all(CORE_PERMISSIONS.profileRead),
      all(CORE_PERMISSIONS.yearRead),
      all(CORE_PERMISSIONS.calendarRead),
      all(ACADEMICS_PERMISSIONS.classRead),
      all(STUDENTS_PERMISSIONS.studentRead),
      all(STUDENTS_PERMISSIONS.correctionReview),
      all(STAFF_PERMISSIONS.staffRead),
      all(ATTENDANCE_PERMISSIONS.read),
      all(ATTENDANCE_PERMISSIONS.amend),
      all(ATTENDANCE_PERMISSIONS.leaveReview),
      all(COMMUNICATION_PERMISSIONS.noticeRead),
      all(COMMUNICATION_PERMISSIONS.noticeManage),
      all(COMMUNICATION_PERMISSIONS.messageSend),
      all(EVENTS_PERMISSIONS.read),
      all(EVENTS_PERMISSIONS.manage),
      all(EXAMS_PERMISSIONS.examRead),
      all(EXAMS_PERMISSIONS.examManage),
      all(TIMETABLE_PERMISSIONS.bellRead),
      all(TIMETABLE_PERMISSIONS.gridRead),
      all(TIMETABLE_PERMISSIONS.bellManage),
      all(TIMETABLE_PERMISSIONS.gridManage),
      all(TIMETABLE_PERMISSIONS.coverManage),
      all(EXAMS_PERMISSIONS.marksEnter),
      all(EXAMS_PERMISSIONS.marksCheck),
      all(EXAMS_PERMISSIONS.marksLock),
      all(EXAMS_PERMISSIONS.resultsRead),
      all(EXAMS_PERMISSIONS.resultsPublish),
      all(EXAMS_PERMISSIONS.reportCardPrint),
      all(EXAMS_PERMISSIONS.hallTicketPrint),
      all(EXAMS_PERMISSIONS.reportCardManage),
      all(EXAMS_PERMISSIONS.remarksWrite),
      all(FEES_PERMISSIONS.structureRead),
      all(FEES_PERMISSIONS.concessionRead),
      all(FEES_PERMISSIONS.concessionApprove),
      all(FEES_PERMISSIONS.duesRead),
      all(FEES_PERMISSIONS.receiptCancel),
      all(FEES_PERMISSIONS.cashbookRead),
      all(FEES_PERMISSIONS.cashbookReopen),
      all(FEES_PERMISSIONS.fineWaive),
      all(FEES_PERMISSIONS.reportRead),
      all(FEES_PERMISSIONS.gatewayManage),
      all(FEES_PERMISSIONS.adjustmentApprove),
      all(FEES_PERMISSIONS.reconciliationRead),
      all(HOMEWORK_PERMISSIONS.read),
      all(HOMEWORK_PERMISSIONS.manage),
      all(LIBRARY_PERMISSIONS.read),
      all(LIBRARY_PERMISSIONS.manage),
      all(DIARY_PERMISSIONS.read),
      all(DIARY_PERMISSIONS.write),
      all(DIARY_PERMISSIONS.publish),
      all(ADMISSIONS_PERMISSIONS.read),
      all(ADMISSIONS_PERMISSIONS.write),
      all(ADMISSIONS_PERMISSIONS.seats),
      all(ADMISSIONS_PERMISSIONS.form),
      all(CERTIFICATES_PERMISSIONS.read),
      all(CERTIFICATES_PERMISSIONS.request),
      all(CERTIFICATES_PERMISSIONS.approve),
      all(RTE_PERMISSIONS.read),
      all(RTE_PERMISSIONS.manage),
      all(RTE_PERMISSIONS.settings),
      all(RTE_PERMISSIONS.claimRead),
      all(RTE_PERMISSIONS.claimManage),
      all(RTE_PERMISSIONS.claimClose),
      all(RTE_PERMISSIONS.scholarshipRead),
      all(RTE_PERMISSIONS.scholarshipManage),
      all(RTE_PERMISSIONS.scholarshipReceive),
      all(STAFF_LEAVE_PERMISSIONS.read),
      all(STAFF_LEAVE_PERMISSIONS.apply),
      all(STAFF_LEAVE_PERMISSIONS.approve),
      all(STAFF_LEAVE_PERMISSIONS.typeManage),
    ],
  },
  {
    key: 'admin_staff',
    name: 'Admin Staff',
    description: 'Students, admissions, certificates, notices, events.',
    grants: [
      all(CORE_PERMISSIONS.moduleRead),
      all(CORE_PERMISSIONS.profileRead),
      all(CORE_PERMISSIONS.yearRead),
      all(CORE_PERMISSIONS.calendarRead),
      all(CORE_PERMISSIONS.calendarManage),
      all(ACADEMICS_PERMISSIONS.classRead),
      all(STUDENTS_PERMISSIONS.studentRead),
      all(STUDENTS_PERMISSIONS.studentManage),
      all(STUDENTS_PERMISSIONS.correctionCreate),
      all(STUDENTS_PERMISSIONS.correctionReview),
      all(STUDENTS_PERMISSIONS.guardianAccess),
      all(DATA_TOOLS_PERMISSIONS.importCreate),
      all(DATA_TOOLS_PERMISSIONS.importCommit),
      all(DATA_TOOLS_PERMISSIONS.jobRead),
      all(STAFF_PERMISSIONS.staffRead),
      all(STAFF_PERMISSIONS.staffManage),
      all(ATTENDANCE_PERMISSIONS.read),
      all(ATTENDANCE_PERMISSIONS.mark),
      all(ATTENDANCE_PERMISSIONS.amend),
      all(ATTENDANCE_PERMISSIONS.leaveReview),
      all(COMMUNICATION_PERMISSIONS.noticeRead),
      all(COMMUNICATION_PERMISSIONS.noticeManage),
      all(COMMUNICATION_PERMISSIONS.messageSend),
      all(EVENTS_PERMISSIONS.read),
      all(EVENTS_PERMISSIONS.manage),
      all(EXAMS_PERMISSIONS.examRead),
      all(EXAMS_PERMISSIONS.examManage),
      all(TIMETABLE_PERMISSIONS.bellRead),
      all(TIMETABLE_PERMISSIONS.gridRead),
      all(TIMETABLE_PERMISSIONS.bellManage),
      all(TIMETABLE_PERMISSIONS.gridManage),
      all(TIMETABLE_PERMISSIONS.coverManage),
      all(EXAMS_PERMISSIONS.marksEnter),
      all(EXAMS_PERMISSIONS.resultsRead),
      all(EXAMS_PERMISSIONS.reportCardPrint),
      all(EXAMS_PERMISSIONS.hallTicketPrint),
      all(FEES_PERMISSIONS.structureRead),
      all(FEES_PERMISSIONS.concessionRead),
      all(FEES_PERMISSIONS.duesRead),
      all(FEES_PERMISSIONS.paymentCollect),
      all(FEES_PERMISSIONS.cashbookClose),
      all(HOMEWORK_PERMISSIONS.read),
      all(HOMEWORK_PERMISSIONS.manage),
      all(LIBRARY_PERMISSIONS.read),
      all(LIBRARY_PERMISSIONS.manage),
      all(DIARY_PERMISSIONS.read),
      all(DIARY_PERMISSIONS.write),
      all(DIARY_PERMISSIONS.publish),
      all(ADMISSIONS_PERMISSIONS.read),
      all(ADMISSIONS_PERMISSIONS.write),
      all(CERTIFICATES_PERMISSIONS.read),
      all(CERTIFICATES_PERMISSIONS.request),
      all(RTE_PERMISSIONS.read),
      all(RTE_PERMISSIONS.manage),
      all(RTE_PERMISSIONS.claimRead),
      all(RTE_PERMISSIONS.claimManage),
      all(RTE_PERMISSIONS.scholarshipRead),
      all(RTE_PERMISSIONS.scholarshipManage),
      all(RTE_PERMISSIONS.scholarshipReceive),
      all(STAFF_LEAVE_PERMISSIONS.read),
      all(STAFF_LEAVE_PERMISSIONS.apply),
      all(STAFF_LEAVE_PERMISSIONS.typeManage),
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Fees, payments, payroll, expenses, finance reports.',
    grants: [
      all(CORE_PERMISSIONS.calendarRead),
      all(ACADEMICS_PERMISSIONS.classRead),
      all(STUDENTS_PERMISSIONS.studentRead),
      all(COMMUNICATION_PERMISSIONS.noticeRead),
      all(EVENTS_PERMISSIONS.read),
      all(FEES_PERMISSIONS.structureRead),
      all(FEES_PERMISSIONS.structureWrite),
      all(FEES_PERMISSIONS.concessionRead),
      all(FEES_PERMISSIONS.concessionWrite),
      all(RTE_PERMISSIONS.read),
      all(RTE_PERMISSIONS.claimRead),
      all(RTE_PERMISSIONS.claimManage),
      all(RTE_PERMISSIONS.scholarshipRead),
      all(RTE_PERMISSIONS.scholarshipReceive),
      all(FEES_PERMISSIONS.duesRead),
      all(FEES_PERMISSIONS.duesRaise),
      all(FEES_PERMISSIONS.reportRead),
      all(FEES_PERMISSIONS.reminderSend),
      all(FEES_PERMISSIONS.reconciliationRead),
      all(FEES_PERMISSIONS.reconciliationResolve),
      all(FEES_PERMISSIONS.adjustmentWrite),
      // Opening balances come in through Data tools (fees slice 16).
      all(DATA_TOOLS_PERMISSIONS.importCreate),
      all(DATA_TOOLS_PERMISSIONS.importCommit),
      all(DATA_TOOLS_PERMISSIONS.jobRead),
      all(FEES_PERMISSIONS.paymentCollect),
      all(FEES_PERMISSIONS.cashbookRead),
      all(FEES_PERMISSIONS.cashbookClose),
      ownRecord(STAFF_LEAVE_PERMISSIONS.read),
      ownRecord(STAFF_LEAVE_PERMISSIONS.apply),
    ],
  },
  {
    key: 'teacher',
    name: 'Teacher',
    description: 'Own classes: attendance, marks, homework, timetable.',
    grants: [
      all(CORE_PERMISSIONS.calendarRead),
      all(ACADEMICS_PERMISSIONS.classRead),
      ownClass(STUDENTS_PERMISSIONS.studentRead),
      ownClass(STUDENTS_PERMISSIONS.correctionCreate),
      ownClass(ATTENDANCE_PERMISSIONS.read),
      ownClass(ATTENDANCE_PERMISSIONS.mark),
      ownClass(ATTENDANCE_PERMISSIONS.correctionRequest),
      all(COMMUNICATION_PERMISSIONS.noticeRead),
      all(EVENTS_PERMISSIONS.read),
      all(EXAMS_PERMISSIONS.examRead),
      all(TIMETABLE_PERMISSIONS.bellRead),
      all(TIMETABLE_PERMISSIONS.gridRead),
      ownClass(EXAMS_PERMISSIONS.marksEnter),
      ownClass(EXAMS_PERMISSIONS.marksCheck),
      ownClass(EXAMS_PERMISSIONS.resultsRead),
      ownClass(EXAMS_PERMISSIONS.reportCardPrint),
      ownClass(EXAMS_PERMISSIONS.hallTicketPrint),
      ownClass(EXAMS_PERMISSIONS.remarksWrite),
      ownClass(HOMEWORK_PERMISSIONS.read),
      ownClass(HOMEWORK_PERMISSIONS.manage),
      all(LIBRARY_PERMISSIONS.read),
      ownClass(LIBRARY_PERMISSIONS.manage),
      ownClass(DIARY_PERMISSIONS.read),
      ownClass(DIARY_PERMISSIONS.write),
      ownClass(DIARY_PERMISSIONS.publish),
      ownRecord(STAFF_LEAVE_PERMISSIONS.read),
      ownRecord(STAFF_LEAVE_PERMISSIONS.apply),
    ],
  },
  {
    key: 'class_teacher',
    name: 'Class Teacher',
    description: 'Teacher plus class-wide view and leave approval.',
    grants: [
      all(CORE_PERMISSIONS.calendarRead),
      all(ACADEMICS_PERMISSIONS.classRead),
      ownClass(STUDENTS_PERMISSIONS.studentRead),
      ownClass(STUDENTS_PERMISSIONS.correctionCreate),
      ownClass(ATTENDANCE_PERMISSIONS.read),
      ownClass(ATTENDANCE_PERMISSIONS.mark),
      ownClass(ATTENDANCE_PERMISSIONS.correctionRequest),
      ownClass(ATTENDANCE_PERMISSIONS.leaveReview),
      all(COMMUNICATION_PERMISSIONS.noticeRead),
      all(EVENTS_PERMISSIONS.read),
      all(EXAMS_PERMISSIONS.examRead),
      all(TIMETABLE_PERMISSIONS.bellRead),
      all(TIMETABLE_PERMISSIONS.gridRead),
      ownClass(EXAMS_PERMISSIONS.marksEnter),
      ownClass(EXAMS_PERMISSIONS.marksCheck),
      ownClass(EXAMS_PERMISSIONS.resultsRead),
      ownClass(EXAMS_PERMISSIONS.reportCardPrint),
      ownClass(EXAMS_PERMISSIONS.hallTicketPrint),
      ownClass(EXAMS_PERMISSIONS.remarksWrite),
      ownClass(HOMEWORK_PERMISSIONS.read),
      ownClass(HOMEWORK_PERMISSIONS.manage),
      all(LIBRARY_PERMISSIONS.read),
      ownClass(LIBRARY_PERMISSIONS.manage),
      ownClass(DIARY_PERMISSIONS.read),
      ownClass(DIARY_PERMISSIONS.write),
      ownClass(DIARY_PERMISSIONS.publish),
      ownRecord(STAFF_LEAVE_PERMISSIONS.read),
      ownRecord(STAFF_LEAVE_PERMISSIONS.apply),
    ],
  },
  {
    key: 'parent',
    name: 'Parent',
    description: "Own children's attendance, fees, notices, results.",
    grants: [
      { permission: STUDENTS_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: ATTENDANCE_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: FEES_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: FEES_PERMISSIONS.childPay, scope: 'own-children' },
      { permission: ATTENDANCE_PERMISSIONS.leaveRequest, scope: 'own-children' },
      { permission: COMMUNICATION_PERMISSIONS.noticeRead, scope: 'own-children' },
      { permission: EVENTS_PERMISSIONS.read, scope: 'own-children' },
      { permission: EXAMS_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: HOMEWORK_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: HOMEWORK_PERMISSIONS.handIn, scope: 'own-children' },
      { permission: LIBRARY_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: DIARY_PERMISSIONS.childRead, scope: 'own-children' },
      { permission: DIARY_PERMISSIONS.acknowledge, scope: 'own-children' },
    ],
  },
  {
    key: 'student',
    name: 'Student',
    description: 'Own timetable, homework, results, notices.',
    grants: [],
  },
];
