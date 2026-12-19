import { fullName, type PersonalDataSection } from '@usms/shared';
import type { Tx } from '../../../platform/context.js';
import type { PersonalDataSource } from '../../../platform/personal-data.js';
import { accounts } from '../../core-auth/index.js';

const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? '';
const facts = (pairs: Array<[string, string | null]>) =>
  pairs.filter((p): p is [string, string] => !!p[1]);

/** The register's part of a child's data: copy for the parent, and erasure (privacy.md §13). */
export const studentsPersonalData: PersonalDataSource = {
  moduleKey: 'students',
  order: 10,

  async copy(db, studentId) {
    const s = await db.student.findUniqueOrThrow({
      where: { id: studentId },
      include: {
        guardians: { include: { guardian: true }, orderBy: { isPrimary: 'desc' } },
        enrollments: {
          include: { academicYear: true, section: { include: { schoolClass: true } } },
          orderBy: { academicYear: { startDate: 'asc' } },
        },
        documents: { include: { file: { select: { originalName: true } } } },
      },
    });
    const out: PersonalDataSection[] = [
      {
        title: 'Child',
        columns: ['Detail', 'What we hold'],
        rows: facts([
          ['Name', fullName(s)],
          ['Admission number', s.admissionNo],
          ['Gender', s.gender],
          ['Date of birth', day(s.dob)],
          ['Blood group', s.bloodGroup],
          ['Category', s.category],
          ['Aadhaar (last 4 digits)', s.aadhaarLast4],
          ['APAAR ID', s.apaarId],
          ['UDISE+ PEN', s.udisePen],
          ['Address', s.address],
          ['Previous school', s.previousSchool],
          ['Status', s.status],
          ['Admitted on', day(s.admittedOn)],
          ['Left on', day(s.leftOn)],
          ['Photo', s.photoFileId ? 'On file' : null],
        ]),
      },
      {
        title: 'Parents and guardians',
        columns: ['Name', 'Relation', 'Mobile', 'Email', 'Occupation'],
        rows: s.guardians.map((g) => [
          g.guardian.name,
          g.relation,
          g.guardian.phone,
          g.guardian.email ?? '',
          g.guardian.occupation ?? '',
        ]),
      },
      {
        title: 'Classes',
        columns: ['Year', 'Class', 'Roll no.'],
        rows: s.enrollments.map((e) => [
          e.academicYear.label,
          `${e.section.schoolClass.name} ${e.section.name}`,
          e.rollNo?.toString() ?? '',
        ]),
      },
      {
        title: 'Documents on file',
        columns: ['Document', 'File', 'Added'],
        rows: s.documents.map((d) => [
          d.title ?? d.type.replaceAll('_', ' '),
          d.file.originalName,
          day(d.createdAt),
        ]),
      },
    ];
    return out;
  },

  async erase(tx, studentId, at) {
    const s = await tx.student.findUniqueOrThrow({
      where: { id: studentId },
      select: {
        photoFileId: true,
        documents: { select: { fileId: true } },
        guardians: { select: { guardianId: true } },
      },
    });
    const documents = s.documents.map((d) => d.fileId);
    await tx.studentDocument.deleteMany({ where: { studentId } });
    // Requested changes hold old and new phones and addresses.
    await tx.studentCorrection.updateMany({
      where: { studentId, status: 'pending' },
      data: { status: 'withdrawn', decidedAt: at },
    });
    const corrections = await tx.studentCorrection.updateMany({
      where: { studentId },
      data: { changes: [], requestedByGuardianId: null },
    });
    await tx.studentGuardian.deleteMany({ where: { studentId } });
    let guardians = 0;
    for (const { guardianId } of s.guardians)
      if (await eraseGuardian(tx, guardianId)) guardians += 1;
    await tx.student.update({
      where: { id: studentId },
      data: { photoFileId: null, address: null, erasedAt: at },
    });
    return {
      counts: {
        photo: s.photoFileId ? 1 : 0,
        documents: documents.length,
        corrections: corrections.count,
        guardians,
      },
      fileIds: s.photoFileId ? [...documents, s.photoFileId] : documents,
    };
  },
};

/** A guardian's contacts go only when no other child at the school still has them. */
async function eraseGuardian(tx: Tx, guardianId: string) {
  if (await tx.studentGuardian.count({ where: { guardianId } })) return false;
  const g = await tx.guardian.findUniqueOrThrow({ where: { id: guardianId } });
  await tx.guardian.update({
    where: { id: guardianId },
    data: { name: 'Erased', phone: '', email: null, occupation: null, userId: null },
  });
  if (g.userId) await accounts.eraseParentLogin(tx, g.userId);
  return true;
}
