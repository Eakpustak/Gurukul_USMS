// Public API of students — the ONLY file other modules may import (MODULES.md §5).
// Search and bulk import are offered through ctx.search / ctx.imports (see routes).
import { classLabel, fullName, type AdmissionData } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../platform/context.js';
import type { Db } from '../../platform/db/index.js';
import { studentsRepo } from './repo/students.repo.js';
import { studentsService } from './services/students.service.js';

/**
 * Admit a student into a year's section (the current year or a later one): the same checks,
 * numbering, sibling linking, audit and event as the Admit form. `then` runs in the same
 * transaction with the new student's id (admissions marks its application Admitted there).
 */
export function admitStudent(
  ctx: PlatformContext,
  year: { id: string; label: string },
  body: AdmissionData,
  meta: AuditRequestMeta,
  then?: (tx: Tx, studentId: string) => Promise<void>,
): Promise<string> {
  return studentsService(ctx).admitInto(year, body, meta, then);
}

export interface RosterStudent {
  studentId: string;
  name: string;
  admissionNo: string;
  rollNo: number | null;
}

/**
 * Students of a section who are still in school, by roll no. (no roll last). Includes those
 * already promoted/detained at year end, so a past day of that year can still be marked.
 */
export async function sectionRoster(db: Db, sectionId: string): Promise<RosterStudent[]> {
  const rows = await studentsRepo.sectionRoster(db, sectionId);
  return rows.map((r) => ({
    studentId: r.student.id,
    name: fullName(r.student),
    admissionNo: r.student.admissionNo,
    rollNo: r.rollNo,
  }));
}

/** Roster size per section (same rule as `sectionRoster`). */
export function rosterCounts(db: Db, sectionIds: string[]): Promise<Map<string, number>> {
  return studentsRepo.rosterCounts(db, sectionIds);
}

/** Is the signed-in user a guardian of this (active) student? For parent-facing reads. */
export function isGuardianOf(db: Db, userId: string, studentId: string): Promise<boolean> {
  return studentsRepo.isGuardianOf(db, userId, studentId);
}

/** The signed-in parent's own guardian details for a child (for a payment gateway's payer). */
export function guardianContact(
  db: Db,
  userId: string,
  studentId: string,
): Promise<{ name: string; phone: string } | null> {
  return studentsRepo.guardianContact(db, userId, studentId);
}

/** For parent alerts: each active student's first name and their guardians' login ids. */
export async function parentLogins(
  db: Db,
  studentIds: string[],
): Promise<Array<{ studentId: string; firstName: string; userIds: string[] }>> {
  if (!studentIds.length) return [];
  const rows = await studentsRepo.parentLogins(db, studentIds);
  return rows.map((r) => ({
    studentId: r.id,
    firstName: r.firstName,
    userIds: r.guardians.map((g) => g.guardian.userId!),
  }));
}

/** Sections the signed-in parent's active children are in now (for parent-addressed content). */
export function childSections(db: Db, userId: string): Promise<string[]> {
  return studentsRepo.childSections(db, userId);
}

/** Parent login ids for children currently in these sections. */
export function parentsInSections(db: Db, sectionIds: string[]): Promise<string[]> {
  if (!sectionIds.length) return Promise.resolve([]);
  return studentsRepo.parentsInSections(db, sectionIds);
}

export interface ChildContacts {
  studentId: string;
  firstName: string;
  sectionId: string;
  /** Primary guardian first, then the others. */
  guardians: Array<{
    guardianId: string;
    name: string;
    /** 10 digits, or "" when missing. */
    phone: string;
    email: string | null;
    isPrimary: boolean;
  }>;
}

/**
 * For messages to parents: children actively enrolled in these sections now, by section and
 * roll no., with every guardian's name, mobile and email (primary first).
 */
export async function guardiansInSections(db: Db, sectionIds: string[]): Promise<ChildContacts[]> {
  if (!sectionIds.length) return [];
  const rows = await studentsRepo.guardiansInSections(db, sectionIds);
  return rows.map((r) => ({
    studentId: r.student.id,
    firstName: r.student.firstName,
    sectionId: r.sectionId,
    guardians: r.student.guardians.map((g) => ({
      guardianId: g.guardian.id,
      name: g.guardian.name,
      phone: g.guardian.phone,
      email: g.guardian.email,
      isPrimary: g.isPrimary,
    })),
  }));
}

export interface StudentPlacement {
  studentId: string;
  name: string;
  firstName: string;
  sectionId: string | null;
  yearId: string | null;
  classLabel: string | null;
  sectionName: string | null;
}

/** Name and current class/section of each student (missing ids are left out). */
export async function placements(
  db: Db,
  studentIds: string[],
): Promise<Map<string, StudentPlacement>> {
  if (!studentIds.length) return new Map();
  const rows = await studentsRepo.placements(db, [...new Set(studentIds)]);
  return new Map(
    rows.map((r) => {
      const e = r.enrollments[0];
      return [
        r.id,
        {
          studentId: r.id,
          name: fullName(r),
          firstName: r.firstName,
          sectionId: e?.section.id ?? null,
          yearId: e?.academicYear.id ?? null,
          classLabel: e
            ? classLabel(e.section.schoolClass.name, e.section.schoolClass.stream)
            : null,
          sectionName: e?.section.name ?? null,
        },
      ];
    }),
  );
}

export interface StudentYearPlacement {
  yearId: string;
  yearLabel: string;
  sectionId: string;
  classLabel: string;
  sectionName: string;
  rollNo: number | null;
  status: string;
}

/** A student's name and class in each academic year (newest first), or null if unknown. */
export async function studentYears(
  db: Db,
  studentId: string,
): Promise<{ studentId: string; name: string; years: StudentYearPlacement[] } | null> {
  const r = await studentsRepo.enrollmentsOf(db, studentId);
  if (!r) return null;
  return {
    studentId: r.id,
    name: fullName(r),
    years: r.enrollments.map((e) => ({
      yearId: e.academicYear.id,
      yearLabel: e.academicYear.label,
      sectionId: e.section.id,
      classLabel: classLabel(e.section.schoolClass.name, e.section.schoolClass.stream),
      sectionName: e.section.name,
      rollNo: e.rollNo,
      status: e.status,
    })),
  };
}

export interface StudentInYear {
  studentId: string;
  name: string;
  admissionNo: string;
  /** Student status now (active, left, …). */
  status: string;
  /** Class and section in that year; null when not enrolled that year. */
  placement: {
    sectionId: string;
    sectionName: string;
    classId: string;
    classLabel: string;
    enrollmentStatus: string;
  } | null;
}

/** Name, admission no. and class in one academic year for each student (missing ids left out). */
export async function studentsInYear(
  db: Db,
  studentIds: string[],
  yearId: string,
): Promise<Map<string, StudentInYear>> {
  if (!studentIds.length) return new Map();
  const rows = await studentsRepo.inYear(db, [...new Set(studentIds)], yearId);
  return new Map(
    rows.map((r) => {
      const e = r.enrollments[0];
      return [
        r.id,
        {
          studentId: r.id,
          name: fullName(r),
          admissionNo: r.admissionNo,
          status: r.status,
          placement: e
            ? {
                sectionId: e.section.id,
                sectionName: e.section.name,
                classId: e.section.schoolClass.id,
                classLabel: classLabel(e.section.schoolClass.name, e.section.schoolClass.stream),
                enrollmentStatus: e.status,
              }
            : null,
        },
      ];
    }),
  );
}

export interface YearRollStudent {
  studentId: string;
  name: string;
  admissionNo: string;
  classId: string;
  /** e.g. "Class 5 A". */
  classLabel: string;
  classOrder: number;
  admittedOn: string;
  leftOn: string | null;
  /** Left the school: student status `left` or enrolment status `left`. */
  left: boolean;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Everyone enrolled in a year, with admission and leaving dates, by class then name (for fee
 * dues). Graduated students count as left.
 */
export async function yearRoll(db: Db, yearId: string): Promise<YearRollStudent[]> {
  const rows = await studentsRepo.yearRoll(db, yearId);
  return rows
    .map((r) => ({
      studentId: r.student.id,
      name: fullName(r.student),
      admissionNo: r.student.admissionNo,
      classId: r.section.schoolClass.id,
      classLabel: `${classLabel(r.section.schoolClass.name, r.section.schoolClass.stream)} ${r.section.name}`,
      classOrder: r.section.schoolClass.sortOrder,
      admittedOn: ymd(r.student.admittedOn),
      leftOn: r.student.leftOn ? ymd(r.student.leftOn) : null,
      left: r.student.status !== 'active' || r.status === 'left',
    }))
    .sort(
      (a, b) =>
        a.classOrder - b.classOrder ||
        a.classLabel.localeCompare(b.classLabel) ||
        a.name.localeCompare(b.name),
    );
}

/** Primary guardian (name, phone) of each student, for staff follow-up (e.g. fee defaulters). */
export async function primaryGuardians(
  db: Db,
  studentIds: string[],
): Promise<Map<string, { name: string; phone: string }>> {
  if (!studentIds.length) return new Map();
  const rows = await studentsRepo.primaryGuardians(db, [...new Set(studentIds)]);
  return new Map(
    rows.map((r) => [r.studentId, { name: r.guardian.name, phone: r.guardian.phone }]),
  );
}

/** Up to `take` active students matching a name or admission no., with their class now. */
export async function findActiveStudents(
  db: Db,
  q: string,
  take = 10,
): Promise<StudentPlacement[]> {
  const ids = (await studentsRepo.findActive(db, q.trim(), take)).map((r) => r.id);
  const placed = await placements(db, ids);
  return ids.flatMap((id) => (placed.has(id) ? [placed.get(id)!] : []));
}

export interface StudentWithGuardians {
  studentId: string;
  name: string;
  firstName: string;
  admissionNo: string;
  status: string;
  photoFileId: string | null;
  /** Primary guardian first. */
  guardians: Array<{
    guardianId: string;
    name: string;
    relation: string;
    phone: string;
    isPrimary: boolean;
  }>;
}

/** A student with all their guardians (who may collect them, visitors.md §13 (5)). */
export async function studentWithGuardians(
  db: Db,
  studentId: string,
): Promise<StudentWithGuardians | null> {
  const r = await studentsRepo.withGuardians(db, studentId);
  if (!r) return null;
  return {
    studentId: r.id,
    name: fullName(r),
    firstName: r.firstName,
    admissionNo: r.admissionNo,
    status: r.status,
    photoFileId: r.photoFileId,
    guardians: r.guardians.map((g) => ({
      guardianId: g.guardian.id,
      name: g.guardian.name,
      relation: g.relation,
      phone: g.guardian.phone,
      isPrimary: g.isPrimary,
    })),
  };
}

/** core.files id of each student's photo (missing or no photo = left out). */
export async function studentPhotos(db: Db, studentIds: string[]): Promise<Map<string, string>> {
  if (!studentIds.length) return new Map();
  const rows = await studentsRepo.photos(db, [...new Set(studentIds)]);
  return new Map(rows.flatMap((r) => (r.photoFileId ? [[r.id, r.photoFileId] as const] : [])));
}

/** A student as a certificate needs them (certificates.md §13 (6), (7), (10)). */
export interface CertificateStudent {
  studentId: string;
  name: string;
  admissionNo: string;
  gender: 'male' | 'female' | 'other';
  dob: string;
  status: string;
  category: string | null;
  apaarId: string | null;
  udisePen: string | null;
  admittedOn: string;
  leftOn: string | null;
  /** Father's and mother's names, when on file. */
  father: string | null;
  mother: string | null;
  /** The parent to name: primary guardian if father or mother, else father, mother, primary. */
  parent: { name: string; relation: string } | null;
  /** Enrolments, newest year first. */
  enrolments: Array<{
    yearId: string;
    sectionId: string;
    yearLabel: string;
    classLabel: string;
    sectionName: string;
    status: string;
  }>;
}

export async function certificateStudent(
  db: Db,
  studentId: string,
): Promise<CertificateStudent | null> {
  const r = await studentsRepo.forCertificate(db, studentId);
  if (!r) return null;
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const gs = r.guardians;
  const isParent = (x: string) => x === 'father' || x === 'mother';
  const primary = gs.find((g) => g.isPrimary);
  const pick =
    (primary && isParent(primary.relation) ? primary : null) ??
    gs.find((g) => g.relation === 'father') ??
    gs.find((g) => g.relation === 'mother') ??
    primary ??
    gs[0] ??
    null;
  return {
    studentId: r.id,
    name: fullName(r),
    admissionNo: r.admissionNo,
    gender: r.gender as CertificateStudent['gender'],
    dob: ymd(r.dob),
    status: r.status,
    category: r.category,
    apaarId: r.apaarId,
    udisePen: r.udisePen,
    admittedOn: ymd(r.admittedOn),
    leftOn: r.leftOn ? ymd(r.leftOn) : null,
    parent: pick ? { name: pick.guardian.name, relation: pick.relation } : null,
    father: gs.find((g) => g.relation === 'father')?.guardian.name ?? null,
    mother: gs.find((g) => g.relation === 'mother')?.guardian.name ?? null,
    enrolments: r.enrollments.map((e) => ({
      yearId: e.academicYear.id,
      sectionId: e.section.id,
      yearLabel: e.academicYear.label,
      classLabel: classLabel(e.section.schoolClass.name, e.section.schoolClass.stream),
      sectionName: e.section.name,
      status: e.status,
    })),
  };
}

/**
 * Mark an active student Left on a date (a Transfer Certificate issued, certificates.md §13 (12)),
 * in the caller's transaction: status, leaving date, their enrolment in that year, audit.
 * A student who isn't active is left as they are (returns false).
 */
export async function markStudentLeft(
  ctx: PlatformContext,
  tx: Tx,
  input: { studentId: string; leftOn: string; yearId: string },
  meta: AuditRequestMeta,
): Promise<boolean> {
  const done = await studentsRepo.markLeft(
    tx,
    input.studentId,
    input.leftOn,
    input.yearId,
    meta.actorId,
  );
  if (!done) return false;
  await ctx.audit.record(tx, meta, {
    action: 'students.student.update',
    entity: 'student',
    entityId: input.studentId,
    before: { status: 'active' },
    after: { status: 'left', leftOn: input.leftOn, by: 'certificates.tc' },
  });
  ctx.sse.broadcast('students.changed', {});
  return true;
}

/**
 * Students who left or graduated on or before `date` (ISO), e.g. for erasing records kept for a
 * set time after leaving (health.md §13 (4)).
 */
export function studentsLeftOnOrBefore(db: Db, date: string): Promise<string[]> {
  return studentsRepo.leftOnOrBefore(db, new Date(`${date}T00:00:00Z`));
}

/** A parent's own guardian record for an active child (who answered a consent, privacy.md). */
export async function guardianOfUser(
  db: Db,
  userId: string,
  studentId: string,
): Promise<{ id: string; name: string; relation: string } | null> {
  const r = await studentsRepo.guardianOfUser(db, userId, studentId);
  return r && { id: r.guardian.id, name: r.guardian.name, relation: r.relation };
}

export interface PrivacyStudent {
  id: string;
  name: string;
  admissionNo: string;
  status: string;
  leftOn: string | null;
  erasedAt: Date | null;
  /** The last year they were enrolled in. */
  lastYearId: string | null;
}

/** Students of any status with what a privacy request needs to know, by id (privacy.md). */
export async function studentsForPrivacy(
  db: Db,
  ids: string[],
): Promise<Map<string, PrivacyStudent>> {
  const rows = await studentsRepo.forPrivacy(db, ids);
  return new Map(
    rows.map((s) => [
      s.id,
      {
        id: s.id,
        name: fullName(s),
        admissionNo: s.admissionNo,
        status: s.status,
        leftOn: s.leftOn?.toISOString().slice(0, 10) ?? null,
        erasedAt: s.erasedAt,
        lastYearId: s.enrollments[0]?.academicYearId ?? null,
      },
    ]),
  );
}
