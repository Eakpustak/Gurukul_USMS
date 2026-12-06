import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

const withSections = {
  sections: { orderBy: { name: 'asc' as const }, select: { id: true, name: true, capacity: true } },
  subjects: {
    select: {
      isOptional: true,
      subject: { select: { id: true, code: true, name: true, kind: true } },
    },
  },
};

export const academicsRepo = {
  /** Setup guide: the current year has a class with a section. */
  async hasSections(db: Q) {
    return (
      (await db.section.count({ where: { schoolClass: { academicYear: { isCurrent: true } } } })) >
      0
    );
  },
  /** Setup guide: a class of the current year has its subjects. */
  async hasClassSubjects(db: Q) {
    return (
      (await db.classSubject.count({
        where: { schoolClass: { academicYear: { isCurrent: true } } },
      })) > 0
    );
  },
  listClasses(db: Q, academicYearId: string) {
    return db.schoolClass.findMany({
      where: { academicYearId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { stream: 'asc' }],
      include: withSections,
    });
  },
  findClass(db: Q, id: string) {
    return db.schoolClass.findUnique({ where: { id }, include: withSections });
  },
  findClassByKey(db: Q, academicYearId: string, name: string, stream: string | null) {
    return db.schoolClass.findFirst({
      where: { academicYearId, name: { equals: name, mode: 'insensitive' }, stream },
      select: { id: true },
    });
  },
  createClass(
    tx: Tx,
    data: { academicYearId: string; name: string; stream: string | null; sortOrder: number },
    actorId: string | null,
  ) {
    return tx.schoolClass.create({
      data: { ...data, createdBy: actorId, updatedBy: actorId },
      include: withSections,
    });
  },
  updateClass(
    tx: Tx,
    id: string,
    data: { name?: string; stream?: string | null; sortOrder?: number },
    actorId: string | null,
  ) {
    return tx.schoolClass.update({
      where: { id },
      data: { ...data, updatedBy: actorId },
      include: withSections,
    });
  },
  deleteClass(tx: Tx, id: string) {
    return tx.schoolClass.delete({ where: { id } });
  },

  findSection(db: Q, id: string) {
    return db.section.findUnique({ where: { id } });
  },
  findSectionByName(db: Q, classId: string, name: string) {
    return db.section.findFirst({
      where: { classId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
  },
  createSection(
    tx: Tx,
    data: { classId: string; name: string; capacity: number | null },
    actorId: string | null,
  ) {
    return tx.section.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  createSections(tx: Tx, classId: string, names: string[], actorId: string | null) {
    return tx.section.createMany({
      data: names.map((name) => ({ classId, name, createdBy: actorId, updatedBy: actorId })),
      skipDuplicates: true,
    });
  },
  updateSection(
    tx: Tx,
    id: string,
    data: { name?: string; capacity?: number | null },
    actorId: string | null,
  ) {
    return tx.section.update({ where: { id }, data: { ...data, updatedBy: actorId } });
  },
  deleteSection(tx: Tx, id: string) {
    return tx.section.delete({ where: { id } });
  },

  /** Catalog with how many classes of `academicYearId` take each subject. */
  listSubjects(db: Q, academicYearId: string) {
    return db.subject.findMany({
      orderBy: [{ kind: 'desc' }, { name: 'asc' }] /* scholastic first */,
      include: {
        _count: { select: { classes: { where: { schoolClass: { academicYearId } } } } },
      },
    });
  },
  listSubjectsPlain(db: Q) {
    return db.subject.findMany({
      orderBy: [{ kind: 'desc' }, { name: 'asc' }] /* scholastic first */,
    });
  },
  findSubject(db: Q, id: string) {
    return db.subject.findUnique({ where: { id } });
  },
  findSubjectClash(db: Q, code: string, name: string) {
    return db.subject.findFirst({
      where: { OR: [{ code }, { name: { equals: name, mode: 'insensitive' } }] },
      select: { id: true, code: true, name: true },
    });
  },
  createSubject(
    tx: Tx,
    data: { code: string; name: string; kind: string },
    actorId: string | null,
  ) {
    return tx.subject.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  updateSubject(
    tx: Tx,
    id: string,
    data: { code?: string; name?: string; kind?: string },
    actorId: string | null,
  ) {
    return tx.subject.update({ where: { id }, data: { ...data, updatedBy: actorId } });
  },
  deleteSubject(tx: Tx, id: string) {
    return tx.subject.delete({ where: { id } });
  },
  existingSubjectIds(db: Q, ids: string[]) {
    return db.subject.findMany({ where: { id: { in: ids } }, select: { id: true } });
  },
  async replaceClassSubjects(
    tx: Tx,
    classId: string,
    links: Array<{ subjectId: string; isOptional: boolean }>,
  ) {
    await tx.classSubject.deleteMany({ where: { classId } });
    if (links.length) {
      await tx.classSubject.createMany({ data: links.map((l) => ({ ...l, classId })) });
    }
  },
  linkSubjects(tx: Tx, links: Array<{ classId: string; subjectId: string; isOptional: boolean }>) {
    return tx.classSubject.createMany({ data: links, skipDuplicates: true });
  },

  findSectionPlacement(db: Q, sectionId: string) {
    return db.section.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        name: true,
        schoolClass: {
          select: { id: true, name: true, stream: true, sortOrder: true, academicYearId: true },
        },
      },
    });
  },

  sectionSubjects(db: Q, sectionId: string) {
    return db.section.findUnique({
      where: { id: sectionId },
      select: {
        schoolClass: {
          select: {
            subjects: { select: { subject: { select: { id: true, code: true, name: true } } } },
          },
        },
      },
    });
  },
};
