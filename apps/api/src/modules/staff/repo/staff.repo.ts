import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const assignmentInclude = {
  subject: { select: { id: true, code: true, name: true } },
  section: {
    select: {
      id: true,
      name: true,
      schoolClass: {
        select: { name: true, stream: true, academicYear: { select: { id: true, label: true } } },
      },
    },
  },
} as const;

export interface StaffFilter {
  q?: string;
  designation?: string;
  status: 'active' | 'left' | 'all';
}

function whereOf(f: StaffFilter): Prisma.StaffWhereInput {
  const and: Prisma.StaffWhereInput[] = [];
  if (f.status !== 'all') and.push({ status: f.status });
  if (f.designation) and.push({ designation: { equals: f.designation, mode: 'insensitive' } });
  if (f.q) {
    const words = f.q.split(/\s+/).filter(Boolean).slice(0, 4);
    const digits = f.q.replace(/\D/g, '');
    and.push({
      OR: [
        { employeeCode: { contains: f.q, mode: 'insensitive' } },
        {
          AND: words.map((w) => ({
            OR: [
              { firstName: { contains: w, mode: 'insensitive' as const } },
              { lastName: { contains: w, mode: 'insensitive' as const } },
              { designation: { contains: w, mode: 'insensitive' as const } },
            ],
          })),
        },
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
      ],
    });
  }
  return { AND: and };
}

const cardSelect = {
  id: true,
  status: true,
  designation: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
} as const;

export const staffRepo = {
  /** Setup guide: someone is on the staff register. */
  async hasStaff(db: Q) {
    return (await db.staff.count({ where: { status: 'active' } })) > 0;
  },
  /** Setup guide: a staff member can sign in. */
  async hasStaffLogin(db: Q) {
    return (await db.staff.count({ where: { status: 'active', userId: { not: null } } })) > 0;
  },
  async list(db: Db, f: StaffFilter, yearId: string | null, page: number, pageSize: number) {
    const where = whereOf(f);
    const [total, rows] = await Promise.all([
      db.staff.count({ where }),
      db.staff.findMany({
        where,
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          assignments: {
            where: yearId
              ? { section: { schoolClass: { academicYearId: yearId } } }
              : { id: { in: [] } },
            include: assignmentInclude,
          },
        },
      }),
    ]);
    return { total, rows };
  },
  async designations(db: Db) {
    const rows = await db.staff.findMany({
      distinct: ['designation'],
      select: { designation: true },
      orderBy: { designation: 'asc' },
    });
    return rows.map((r) => r.designation);
  },
  findDetail(db: Q, id: string) {
    return db.staff.findUnique({
      where: { id },
      include: { assignments: { include: assignmentInclude, orderBy: { createdAt: 'desc' } } },
    });
  },
  find(db: Q, id: string) {
    return db.staff.findUnique({ where: { id } });
  },
  findByCode(db: Q, employeeCode: string) {
    return db.staff.findFirst({ where: { employeeCode }, select: { id: true } });
  },
  latestCode(db: Q) {
    return db.staff.findFirst({ orderBy: { createdAt: 'desc' }, select: { employeeCode: true } });
  },
  count(db: Q) {
    return db.staff.count();
  },
  create(tx: Tx, data: Prisma.StaffUncheckedCreateInput) {
    return tx.staff.create({ data });
  },
  update(tx: Tx, id: string, data: Prisma.StaffUncheckedUpdateInput) {
    return tx.staff.update({ where: { id }, data });
  },

  /** Class teachers of these sections (other than `exceptStaffId`). */
  classTeachersOf(db: Q, sectionIds: string[], exceptStaffId: string) {
    return db.staffAssignment.findMany({
      where: {
        sectionId: { in: sectionIds },
        role: 'class_teacher',
        staffId: { not: exceptStaffId },
      },
      select: { sectionId: true, staff: { select: { firstName: true, lastName: true } } },
    });
  },
  async replaceClassTeacher(
    tx: Tx,
    staffId: string,
    yearId: string,
    sectionIds: string[],
    actorId: string | null,
  ) {
    await tx.staffAssignment.deleteMany({
      where: {
        staffId,
        role: 'class_teacher',
        section: { schoolClass: { academicYearId: yearId } },
      },
    });
    if (sectionIds.length) {
      await tx.staffAssignment.createMany({
        data: sectionIds.map((sectionId) => ({
          staffId,
          sectionId,
          role: 'class_teacher',
          createdBy: actorId,
        })),
      });
    }
  },

  /** Sections a *signed-in user* teaches in a year (any role, or just `role`), while current staff. */
  async sectionsTaughtBy(
    db: Q,
    userId: string,
    academicYearId: string,
    role?: 'class_teacher' | 'subject_teacher',
  ) {
    const rows = await db.staffAssignment.findMany({
      where: {
        ...(role ? { role } : {}),
        staff: { userId, status: 'active' },
        section: { schoolClass: { academicYearId } },
      },
      select: { sectionId: true },
    });
    return [...new Set(rows.map((r) => r.sectionId))];
  },

  /** (section, subject) pairs the user teaches as an active subject teacher in a year. */
  async subjectsTaughtBy(db: Q, userId: string, academicYearId: string) {
    const rows = await db.staffAssignment.findMany({
      where: {
        role: 'subject_teacher',
        subjectId: { not: null },
        staff: { userId, status: 'active' },
        section: { schoolClass: { academicYearId } },
      },
      select: { sectionId: true, subjectId: true },
    });
    return rows.map((r) => ({ sectionId: r.sectionId, subjectId: r.subjectId! }));
  },

  /** Login ids of the active class teachers of a section. */
  async classTeacherLogins(db: Q, sectionId: string) {
    const rows = await db.staffAssignment.findMany({
      where: {
        sectionId,
        role: 'class_teacher',
        staff: { status: 'active', userId: { not: null } },
      },
      select: { staff: { select: { userId: true } } },
    });
    return [...new Set(rows.map((r) => r.staff.userId!))];
  },

  /** Who already teaches these section + subject pairs (other than `exceptStaffId`). */
  subjectTeachersOf(
    db: Q,
    pairs: Array<{ sectionId: string; subjectId: string }>,
    exceptStaffId: string,
  ) {
    if (!pairs.length) return Promise.resolve([]);
    return db.staffAssignment.findMany({
      where: {
        role: 'subject_teacher',
        staffId: { not: exceptStaffId },
        OR: pairs.map((p) => ({ sectionId: p.sectionId, subjectId: p.subjectId })),
      },
      select: {
        sectionId: true,
        subjectId: true,
        staff: { select: { firstName: true, lastName: true } },
      },
    });
  },
  async replaceTeaching(
    tx: Tx,
    staffId: string,
    yearId: string,
    pairs: Array<{ sectionId: string; subjectId: string }>,
    actorId: string | null,
  ) {
    await tx.staffAssignment.deleteMany({
      where: {
        staffId,
        role: 'subject_teacher',
        section: { schoolClass: { academicYearId: yearId } },
      },
    });
    if (pairs.length) {
      await tx.staffAssignment.createMany({
        data: pairs.map((p) => ({ staffId, ...p, role: 'subject_teacher', createdBy: actorId })),
      });
    }
  },

  /** Active staff by first name (public API: timetable). */
  activeStaff(db: Q) {
    return db.staff.findMany({
      where: { status: 'active' },
      select: { id: true, designation: true, firstName: true, middleName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
  },

  /** Active staff by name or employee code (public API: library-books borrowers). */
  findActive(db: Q, q: string, take: number) {
    const words = q.split(/\s+/).filter(Boolean).slice(0, 3);
    return db.staff.findMany({
      where: {
        status: 'active',
        AND: words.map((w) => ({
          OR: [
            { firstName: { contains: w, mode: 'insensitive' as const } },
            { middleName: { contains: w, mode: 'insensitive' as const } },
            { lastName: { contains: w, mode: 'insensitive' as const } },
            { employeeCode: { equals: w, mode: 'insensitive' as const } },
          ],
        })),
      },
      select: cardSelect,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take,
    });
  },

  /** Name cards of these staff members, current or former (public API). */
  /** Everyone on the register, current first (public API: service book). */
  allCards(db: Q) {
    return db.staff.findMany({
      select: cardSelect,
      orderBy: [{ status: 'asc' }, { firstName: 'asc' }, { lastName: 'asc' }],
    });
  },

  /** What the staff record says for a service book. */
  serviceFacts(db: Q, where: { id: string } | { userId: string }) {
    return db.staff.findFirst({
      where,
      select: { ...cardSelect, joinedOn: true, leftOn: true, qualification: true },
    });
  },

  cards(db: Q, ids: string[]) {
    return db.staff.findMany({ where: { id: { in: ids } }, select: cardSelect });
  },

  /** A staff member's name and designation, by id or by login (public API: timetable). */
  nameCard(db: Q, where: { id: string } | { userId: string; status: 'active' }) {
    return db.staff.findFirst({
      where,
      select: { id: true, designation: true, firstName: true, middleName: true, lastName: true },
    });
  },

  /** Logins of these staff members (public API: timetable substitutes). */
  userIds(db: Q, ids: string[]) {
    return db.staff.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } });
  },

  /** Subject teachers of these sections (public API: timetable). */
  subjectTeachersOfSections(db: Q, sectionIds: string[]) {
    return db.staffAssignment.findMany({
      where: { role: 'subject_teacher', sectionId: { in: sectionIds }, subjectId: { not: null } },
      select: {
        sectionId: true,
        subjectId: true,
        staff: { select: { id: true, firstName: true, middleName: true, lastName: true } },
      },
    });
  },

  addSubjectTeacher(
    tx: Tx,
    p: { staffId: string; sectionId: string; subjectId: string; createdBy: string | null },
  ) {
    return tx.staffAssignment.create({ data: { ...p, role: 'subject_teacher' } });
  },

  async existingCodes(db: Q, codes: string[]) {
    const rows = await db.staff.findMany({
      where: { employeeCode: { in: codes } },
      select: { employeeCode: true },
    });
    return new Set(rows.map((r) => r.employeeCode));
  },
};
