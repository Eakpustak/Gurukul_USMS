import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** A student's enrolment row with its section, class and year (shared-kernel reads). */
const placementInclude = {
  academicYear: { select: { id: true, label: true } },
  section: {
    select: {
      id: true,
      name: true,
      schoolClass: { select: { id: true, name: true, stream: true, sortOrder: true } },
    },
  },
} as const;

export interface StudentFilter {
  yearId: string | null;
  /** Start of that year: students placed only in a later year (admitted ahead) show that place. */
  joiningAfter?: Date;
  q?: string;
  classId?: string;
  sectionId?: string;
  status: 'active' | 'left' | 'graduated' | 'all';
  /** Own-class scope: only students enrolled (this year) in these sections. */
  onlySections?: string[];
}

function whereOf(f: StudentFilter): Prisma.StudentWhereInput {
  const and: Prisma.StudentWhereInput[] = [];
  if (f.status !== 'all') and.push({ status: f.status });
  if (f.q) {
    const words = f.q.split(/\s+/).filter(Boolean).slice(0, 4);
    const digits = f.q.replace(/\D/g, '');
    and.push({
      OR: [
        { admissionNo: { contains: f.q, mode: 'insensitive' } },
        // Every word must match some part of the name ("aarav sharma").
        {
          AND: words.map((w) => ({
            OR: [
              { firstName: { contains: w, mode: 'insensitive' as const } },
              { middleName: { contains: w, mode: 'insensitive' as const } },
              { lastName: { contains: w, mode: 'insensitive' as const } },
            ],
          })),
        },
        ...(digits.length >= 4
          ? [{ guardians: { some: { guardian: { phone: { contains: digits } } } } }]
          : []),
      ],
    });
  }
  if (f.yearId && (f.classId || f.sectionId)) {
    and.push({
      enrollments: {
        some: {
          academicYearId: f.yearId,
          ...(f.sectionId ? { sectionId: f.sectionId } : {}),
          ...(f.classId ? { section: { classId: f.classId } } : {}),
        },
      },
    });
  }
  if (f.onlySections) {
    and.push({
      enrollments: {
        some: { academicYearId: f.yearId ?? '', sectionId: { in: f.onlySections } },
      },
    });
  }
  return { AND: and };
}

export const studentsRepo = {
  /** Setup guide: a student is on the register. */
  async hasStudents(db: Q) {
    return (await db.student.count({ where: { status: 'active' } })) > 0;
  },
  async list(db: Db, f: StudentFilter, page: number, pageSize: number) {
    const where = whereOf(f);
    const [total, rows] = await Promise.all([
      db.student.count({ where }),
      db.student.findMany({
        where,
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { admissionNo: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          enrollments: {
            where: f.yearId
              ? f.joiningAfter
                ? {
                    OR: [
                      { academicYearId: f.yearId },
                      { academicYear: { startDate: { gt: f.joiningAfter } } },
                    ],
                  }
                : { academicYearId: f.yearId }
              : { id: { in: [] } },
            // This year's place first, else the next year they join in.
            orderBy: { academicYear: { startDate: 'asc' } },
            include: placementInclude,
          },
          guardians: {
            where: { isPrimary: true },
            include: { guardian: { select: { name: true, phone: true } } },
          },
        },
      }),
    ]);
    return { total, rows };
  },

  findDetail(db: Q, id: string) {
    return db.student.findUnique({
      where: { id },
      include: {
        enrollments: { include: placementInclude, orderBy: { createdAt: 'desc' } },
        documents: {
          orderBy: { createdAt: 'desc' },
          include: {
            file: { select: { originalName: true, mime: true, size: true, deletedAt: true } },
          },
        },
        guardians: {
          orderBy: [{ isPrimary: 'desc' }],
          include: {
            guardian: {
              include: {
                students: {
                  where: { studentId: { not: id } },
                  select: {
                    student: {
                      select: {
                        id: true,
                        firstName: true,
                        middleName: true,
                        lastName: true,
                        admissionNo: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  },
  async isEnrolledIn(db: Q, studentId: string, academicYearId: string, sectionIds: string[]) {
    const n = await db.enrollment.count({
      where: { studentId, academicYearId, sectionId: { in: sectionIds } },
    });
    return n > 0;
  },
  findStudent(db: Q, id: string) {
    return db.student.findUnique({ where: { id } });
  },

  /** Highest all-digit admission number, for "next number" suggestions. */
  async maxNumericAdmissionNo(db: Q): Promise<bigint | null> {
    const rows = await db.$queryRaw<Array<{ max: bigint | null }>>`
      SELECT max(admission_no::numeric)::bigint AS max FROM students WHERE admission_no ~ '^[0-9]{1,18}$'`;
    return rows[0]?.max ?? null;
  },
  findByAdmissionNo(db: Q, admissionNo: string) {
    return db.student.findFirst({ where: { admissionNo }, select: { id: true } });
  },
  findByApaar(db: Q, apaarId: string) {
    return db.student.findFirst({ where: { apaarId }, select: { id: true } });
  },
  findByPen(db: Q, udisePen: string) {
    return db.student.findFirst({ where: { udisePen }, select: { id: true } });
  },
  createStudent(tx: Tx, data: Prisma.StudentUncheckedCreateInput) {
    return tx.student.create({ data });
  },
  updateStudent(tx: Tx, id: string, data: Prisma.StudentUncheckedUpdateInput) {
    return tx.student.update({ where: { id }, data });
  },

  /* ------------------------------------------------------------ guardians */

  findGuardian(db: Q, id: string) {
    return db.guardian.findUnique({ where: { id } });
  },
  findGuardianByPhoneAndName(db: Q, phone: string, name: string) {
    return db.guardian.findFirst({
      where: { phone, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
  },
  lookupGuardiansByPhone(db: Q, phone: string) {
    return db.guardian.findMany({
      where: { phone },
      take: 10,
      include: {
        students: {
          select: {
            student: {
              select: {
                id: true,
                firstName: true,
                middleName: true,
                lastName: true,
                admissionNo: true,
              },
            },
          },
        },
      },
    });
  },
  createGuardian(
    tx: Tx,
    data: { name: string; phone: string; email: string | null; occupation: string | null },
    actorId: string | null,
  ) {
    return tx.guardian.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  /** A parent's own guardian record and the current students linked to it. */
  /** One student's name and every enrolment (one per year), newest year first. */
  enrollmentsOf(db: Q, studentId: string) {
    return db.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        enrollments: {
          orderBy: { academicYear: { startDate: 'desc' } },
          select: { rollNo: true, status: true, ...placementInclude },
        },
      },
    });
  },

  /** Primary guardian (name, phone) of each student. */
  primaryGuardians(db: Q, studentIds: string[]) {
    return db.studentGuardian.findMany({
      where: { studentId: { in: studentIds }, isPrimary: true },
      select: { studentId: true, guardian: { select: { name: true, phone: true } } },
    });
  },

  /** Every enrolment of a year with the student's dates (for fee dues). */
  yearRoll(db: Q, yearId: string) {
    return db.enrollment.findMany({
      where: { academicYearId: yearId },
      select: {
        status: true,
        section: {
          select: {
            name: true,
            schoolClass: { select: { id: true, name: true, stream: true, sortOrder: true } },
          },
        },
        student: {
          select: {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            admissionNo: true,
            status: true,
            admittedOn: true,
            leftOn: true,
          },
        },
      },
    });
  },

  /** Students with their enrolment (if any) in one academic year. */
  /** Active → left on a date, with the year's enrolment (a TC). False when not active. */
  /** Ids of students who left or graduated on or before `date`. */
  async leftOnOrBefore(db: Q, date: Date) {
    const rows = await db.student.findMany({
      where: { status: { in: ['left', 'graduated'] }, leftOn: { lte: date } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  },
  async markLeft(tx: Tx, studentId: string, leftOn: string, yearId: string, by: string | null) {
    const r = await tx.student.updateMany({
      where: { id: studentId, status: 'active' },
      data: { status: 'left', leftOn: new Date(`${leftOn}T00:00:00Z`), updatedBy: by },
    });
    if (!r.count) return false;
    await tx.enrollment.updateMany({
      where: { studentId, academicYearId: yearId, status: 'active' },
      data: { status: 'left' },
    });
    return true;
  },

  /** Everything a certificate prints, with every enrolment (newest year first). */
  forCertificate(db: Q, studentId: string) {
    return db.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        admissionNo: true,
        gender: true,
        dob: true,
        status: true,
        category: true,
        apaarId: true,
        udisePen: true,
        admittedOn: true,
        leftOn: true,
        guardians: {
          select: { relation: true, isPrimary: true, guardian: { select: { name: true } } },
        },
        enrollments: {
          include: {
            ...placementInclude,
            academicYear: { select: { id: true, label: true, startDate: true } },
          },
          orderBy: { academicYear: { startDate: 'desc' } },
        },
      },
    });
  },

  inYear(db: Q, studentIds: string[], yearId: string) {
    return db.student.findMany({
      where: { id: { in: studentIds } },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        admissionNo: true,
        status: true,
        enrollments: { where: { academicYearId: yearId }, include: placementInclude },
      },
    });
  },

  /** Students with their latest live enrolment (active/promoted/detained), for display. */
  placements(db: Q, studentIds: string[]) {
    return db.student.findMany({
      where: { id: { in: studentIds } },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        enrollments: {
          where: { status: { in: ['active', 'promoted', 'detained'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: placementInclude,
        },
      },
    });
  },

  /** Photo file id of each student (null = none). */
  photos(db: Q, studentIds: string[]) {
    return db.student.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, photoFileId: true },
    });
  },

  /** Sections the login's active children are currently enrolled in. */
  async childSections(db: Q, userId: string) {
    const rows = await db.enrollment.findMany({
      where: {
        status: 'active',
        student: { status: 'active', guardians: { some: { guardian: { userId } } } },
      },
      select: { sectionId: true },
      distinct: ['sectionId'],
    });
    return rows.map((r) => r.sectionId);
  },

  /** Login ids of guardians of active students actively enrolled in these sections. */
  async parentsInSections(db: Q, sectionIds: string[]) {
    const rows = await db.guardian.findMany({
      where: {
        userId: { not: null },
        students: {
          some: {
            student: {
              status: 'active',
              enrollments: { some: { status: 'active', sectionId: { in: sectionIds } } },
            },
          },
        },
      },
      select: { userId: true },
    });
    return rows.map((r) => r.userId!);
  },

  /** Active students enrolled now (active) in these sections, with their guardians' contacts. */
  guardiansInSections(db: Q, sectionIds: string[]) {
    return db.enrollment.findMany({
      where: { sectionId: { in: sectionIds }, status: 'active', student: { status: 'active' } },
      orderBy: [{ sectionId: 'asc' }, { rollNo: { sort: 'asc', nulls: 'last' } }],
      select: {
        sectionId: true,
        student: {
          select: {
            id: true,
            firstName: true,
            guardians: {
              orderBy: [{ isPrimary: 'desc' }, { guardianId: 'asc' }],
              select: {
                isPrimary: true,
                guardian: { select: { id: true, name: true, phone: true, email: true } },
              },
            },
          },
        },
      },
    });
  },

  /** Is this login a guardian of this active student? */
  /** Active students whose name or admission no. matches (for a quick picker). */
  findActive(db: Q, q: string, take: number) {
    const words = q.split(/\s+/).filter(Boolean).slice(0, 3);
    return db.student.findMany({
      where: {
        status: 'active',
        AND: words.map((w) => ({
          OR: [
            { firstName: { contains: w, mode: 'insensitive' as const } },
            { lastName: { contains: w, mode: 'insensitive' as const } },
            { admissionNo: { contains: w, mode: 'insensitive' as const } },
          ],
        })),
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take,
      select: { id: true },
    });
  },

  /** A student with every guardian (primary first), for who may collect them. */
  withGuardians(db: Q, studentId: string) {
    return db.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        admissionNo: true,
        status: true,
        photoFileId: true,
        guardians: {
          orderBy: [{ isPrimary: 'desc' }],
          select: {
            relation: true,
            isPrimary: true,
            guardian: { select: { id: true, name: true, phone: true } },
          },
        },
      },
    });
  },

  guardianOfUser(db: Q, userId: string, studentId: string) {
    return db.studentGuardian.findFirst({
      where: { studentId, guardian: { userId }, student: { status: 'active' } },
      select: { relation: true, guardian: { select: { id: true, name: true } } },
    });
  },

  forPrivacy(db: Q, ids: string[]) {
    return db.student.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        firstName: true,
        middleName: true,
        lastName: true,
        admissionNo: true,
        status: true,
        leftOn: true,
        erasedAt: true,
        enrollments: {
          select: { academicYearId: true },
          orderBy: { academicYear: { startDate: 'desc' } },
          take: 1,
        },
      },
    });
  },

  async isGuardianOf(db: Q, userId: string, studentId: string) {
    const n = await db.studentGuardian.count({
      where: { studentId, guardian: { userId }, student: { status: 'active' } },
    });
    return n > 0;
  },

  /** The guardian record of this login for this student (name, phone). */
  guardianContact(db: Q, userId: string, studentId: string) {
    return db.guardian.findFirst({
      where: { userId, students: { some: { studentId } } },
      select: { name: true, phone: true },
    });
  },

  /** Active students' first names and their guardians' login ids (guardians with a login). */
  parentLogins(db: Q, studentIds: string[]) {
    return db.student.findMany({
      where: { id: { in: studentIds }, status: 'active' },
      select: {
        id: true,
        firstName: true,
        guardians: {
          where: { guardian: { userId: { not: null } } },
          select: { guardian: { select: { userId: true } } },
        },
      },
    });
  },

  myChildren(db: Q, userId: string) {
    return db.guardian.findUnique({
      where: { userId },
      select: {
        name: true,
        students: {
          where: { student: { status: 'active' } },
          orderBy: { student: { firstName: 'asc' } },
          select: {
            relation: true,
            student: {
              select: {
                id: true,
                firstName: true,
                middleName: true,
                lastName: true,
                admissionNo: true,
                photoFileId: true,
                enrollments: {
                  where: { status: { in: ['active', 'promoted', 'detained'] } },
                  orderBy: { createdAt: 'desc' },
                  take: 1,
                  include: placementInclude,
                },
              },
            },
          },
        },
      },
    });
  },
  updateGuardian(tx: Tx, id: string, data: Prisma.GuardianUncheckedUpdateInput) {
    return tx.guardian.update({ where: { id }, data });
  },
  /** Their login was deleted; the office can turn the parent app on again as new. */
  async unlinkLogin(db: Q, userId: string) {
    await db.guardian.updateMany({ where: { userId }, data: { userId: null } });
  },
  studentGuardians(db: Q, studentId: string) {
    return db.studentGuardian.findMany({ where: { studentId } });
  },
  link(
    tx: Tx,
    data: { studentId: string; guardianId: string; relation: string; isPrimary: boolean },
  ) {
    return tx.studentGuardian.create({ data });
  },
  unlink(tx: Tx, studentId: string, guardianId: string) {
    return tx.studentGuardian.delete({
      where: { studentId_guardianId: { studentId, guardianId } },
    });
  },
  clearPrimary(tx: Tx, studentId: string) {
    return tx.studentGuardian.updateMany({ where: { studentId }, data: { isPrimary: false } });
  },
  setRelation(tx: Tx, studentId: string, guardianId: string, relation: string) {
    return tx.studentGuardian.update({
      where: { studentId_guardianId: { studentId, guardianId } },
      data: { relation },
    });
  },
  /** Clears primary first so the one-primary partial index is never violated. */
  async setPrimary(tx: Tx, studentId: string, guardianId: string) {
    await tx.studentGuardian.updateMany({ where: { studentId }, data: { isPrimary: false } });
    await tx.studentGuardian.update({
      where: { studentId_guardianId: { studentId, guardianId } },
      data: { isPrimary: true },
    });
  },

  /* ----------------------------------------------------------- enrolment */

  findEnrollment(db: Q, studentId: string, academicYearId: string) {
    return db.enrollment.findUnique({
      where: { studentId_academicYearId: { studentId, academicYearId } },
      include: placementInclude,
    });
  },
  rollHolder(db: Q, sectionId: string, rollNo: number) {
    return db.enrollment.findUnique({
      where: { sectionId_rollNo: { sectionId, rollNo } },
      select: { studentId: true, student: { select: { firstName: true, lastName: true } } },
    });
  },
  upsertEnrollment(
    tx: Tx,
    data: { studentId: string; academicYearId: string; sectionId: string; rollNo: number | null },
    actorId: string | null,
  ) {
    return tx.enrollment.upsert({
      where: {
        studentId_academicYearId: {
          studentId: data.studentId,
          academicYearId: data.academicYearId,
        },
      },
      create: { ...data, createdBy: actorId, updatedBy: actorId },
      update: { sectionId: data.sectionId, rollNo: data.rollNo, updatedBy: actorId },
      include: placementInclude,
    });
  },
  setEnrollmentStatus(tx: Tx, studentId: string, academicYearId: string, status: string) {
    return tx.enrollment.updateMany({ where: { studentId, academicYearId }, data: { status } });
  },

  /* -------------------------------------------------------- bulk checks */

  async existingIds(db: Q, v: { admissionNos: string[]; apaarIds: string[]; pens: string[] }) {
    const [adm, apaar, pen] = await Promise.all([
      db.student.findMany({
        where: { admissionNo: { in: v.admissionNos } },
        select: { admissionNo: true },
      }),
      db.student.findMany({ where: { apaarId: { in: v.apaarIds } }, select: { apaarId: true } }),
      db.student.findMany({ where: { udisePen: { in: v.pens } }, select: { udisePen: true } }),
    ]);
    return {
      admissionNos: new Set(adm.map((r) => r.admissionNo)),
      apaarIds: new Set(apaar.map((r) => r.apaarId!)),
      pens: new Set(pen.map((r) => r.udisePen!)),
    };
  },
  async takenRolls(db: Q, sectionIds: string[]) {
    const rows = await db.enrollment.findMany({
      where: { sectionId: { in: sectionIds }, rollNo: { not: null } },
      select: { sectionId: true, rollNo: true },
    });
    return new Set(rows.map((r) => `${r.sectionId}:${r.rollNo}`));
  },

  /* ----------------------------------------------------------- promotion */

  /** A section's students who are still in school, incl. those already moved on (shown as done). */
  sectionRoster(db: Q, sectionId: string) {
    return db.enrollment.findMany({
      where: {
        sectionId,
        status: { in: ['active', 'promoted', 'detained'] },
        student: { status: 'active' },
      },
      orderBy: [{ rollNo: { sort: 'asc', nulls: 'last' } }],
      select: {
        rollNo: true,
        academicYearId: true,
        student: {
          select: {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            admissionNo: true,
          },
        },
      },
    });
  },
  /** Roster sizes per section (same rule as sectionRoster). */
  async rosterCounts(db: Q, sectionIds: string[]) {
    const rows = await db.enrollment.groupBy({
      by: ['sectionId'],
      where: {
        sectionId: { in: sectionIds },
        status: { in: ['active', 'promoted', 'detained'] },
        student: { status: 'active' },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.sectionId, r._count._all]));
  },
  enrollmentsIn(db: Q, studentIds: string[], academicYearId: string) {
    return db.enrollment.findMany({
      where: { studentId: { in: studentIds }, academicYearId },
      include: {
        ...placementInclude,
        student: {
          select: { id: true, firstName: true, middleName: true, lastName: true, status: true },
        },
      },
    });
  },
  createEnrollment(
    tx: Tx,
    data: { studentId: string; academicYearId: string; sectionId: string; rollNo: number | null },
    actorId: string | null,
  ) {
    return tx.enrollment.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  setEnrollmentStatusById(tx: Tx, id: string, status: string, actorId: string | null) {
    return tx.enrollment.update({ where: { id }, data: { status, updatedBy: actorId } });
  },
  async maxRoll(db: Q, sectionId: string) {
    const r = await db.enrollment.aggregate({ where: { sectionId }, _max: { rollNo: true } });
    return r._max.rollNo ?? 0;
  },
  setRoll(tx: Tx, studentId: string, academicYearId: string, rollNo: number) {
    return tx.enrollment.update({
      where: { studentId_academicYearId: { studentId, academicYearId } },
      data: { rollNo },
    });
  },

  /* ---------------------------------------------------- photo, documents */

  setPhoto(tx: Tx, id: string, photoFileId: string | null, actorId: string | null) {
    return tx.student.update({ where: { id }, data: { photoFileId, updatedBy: actorId } });
  },
  addDocument(
    tx: Tx,
    data: {
      studentId: string;
      fileId: string;
      type: string;
      title: string | null;
      uploadedBy: string | null;
    },
  ) {
    return tx.studentDocument.create({ data });
  },
  findDocument(db: Q, studentId: string, id: string) {
    return db.studentDocument.findFirst({ where: { id, studentId } });
  },
  deleteDocument(tx: Tx, id: string) {
    return tx.studentDocument.delete({ where: { id } });
  },

  /** Students on a section's roll this year, for ID cards. */
  cardRows(db: Q, sectionId: string, academicYearId: string) {
    return db.enrollment.findMany({
      where: { sectionId, academicYearId, status: 'active', student: { status: 'active' } },
      orderBy: [{ rollNo: { sort: 'asc', nulls: 'last' } }],
      select: {
        rollNo: true,
        student: {
          select: {
            id: true,
            admissionNo: true,
            firstName: true,
            middleName: true,
            lastName: true,
            dob: true,
            bloodGroup: true,
            address: true,
            photoFileId: true,
            guardians: {
              where: { isPrimary: true },
              select: { guardian: { select: { name: true, phone: true } } },
            },
          },
        },
      },
    });
  },
};
