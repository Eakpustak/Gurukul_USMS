import {
  classLabel,
  fullName,
  todayIst,
  type AdmissionSchema,
  type EnrollmentPutSchema,
  type GuardianLinkSchema,
  type GuardianPatchSchema,
  type Placement,
  type StudentDetail,
  type StudentList,
  type StudentListQuerySchema,
  type StudentPatchSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement } from '../../academics/index.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import { studentsRepo } from '../repo/students.repo.js';

type DetailRow = NonNullable<Awaited<ReturnType<typeof studentsRepo.findDetail>>>;
type EnrollmentRow = DetailRow['enrollments'][number];

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date) => d.toISOString().slice(0, 10);

const toPlacement = (e: EnrollmentRow): Placement => ({
  enrollmentId: e.id,
  yearId: e.academicYear.id,
  yearLabel: e.academicYear.label,
  classId: e.section.schoolClass.id,
  classLabel: classLabel(e.section.schoolClass.name, e.section.schoolClass.stream),
  sectionId: e.section.id,
  sectionName: e.section.name,
  rollNo: e.rollNo,
  status: e.status,
});

const toDetail = (r: DetailRow): StudentDetail => ({
  id: r.id,
  admissionNo: r.admissionNo,
  firstName: r.firstName,
  middleName: r.middleName,
  lastName: r.lastName,
  name: fullName(r),
  gender: r.gender as StudentDetail['gender'],
  dob: fromDate(r.dob),
  bloodGroup: r.bloodGroup as StudentDetail['bloodGroup'],
  category: r.category as StudentDetail['category'],
  aadhaarLast4: r.aadhaarLast4,
  apaarId: r.apaarId,
  udisePen: r.udisePen,
  address: r.address,
  previousSchool: r.previousSchool,
  status: r.status as StudentDetail['status'],
  admittedOn: fromDate(r.admittedOn),
  guardians: r.guardians.map((g) => ({
    id: g.guardian.id,
    name: g.guardian.name,
    phone: g.guardian.phone,
    email: g.guardian.email,
    occupation: g.guardian.occupation,
    relation: g.relation as StudentDetail['guardians'][number]['relation'],
    isPrimary: g.isPrimary,
    siblings: g.guardian.students.map((s) => ({
      id: s.student.id,
      name: fullName(s.student),
      admissionNo: s.student.admissionNo,
    })),
  })),
  placements: r.enrollments.map(toPlacement),
});

/** Field names only: audit says *what* changed without copying personal data into the log. */
const PII_FIELDS = new Set(['dob', 'aadhaarLast4', 'address', 'phone', 'email']);
const describeChange = (patch: Record<string, unknown>) =>
  Object.keys(patch).filter((k) => patch[k] !== undefined);

export function studentsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('students.changed', {});

  const currentYear = async () => {
    const year = await resolveAcademicYear(ctx.db);
    if (!year) {
      throw new AppError('CONFLICT', 409, 'Set the current academic year in Settings first.');
    }
    return year;
  };

  /** Section must exist and belong to the year; roll no. must be free in that section. */
  const checkPlacement = async (
    yearId: string,
    sectionId: string,
    rollNo: number | null | undefined,
    studentId?: string,
  ) => {
    const placement = await getSectionPlacement(ctx.db, sectionId);
    if (!placement) throw errors.notFound('Section');
    if (placement.yearId !== yearId) {
      throw errors.conflict("That section isn't in the current academic year.");
    }
    if (rollNo) {
      const holder = await studentsRepo.rollHolder(ctx.db, sectionId, rollNo);
      if (holder && holder.studentId !== studentId) {
        throw errors.conflict(
          `Roll no. ${rollNo} in ${placement.classLabel}-${placement.sectionName} is already ${fullName(holder.student)}'s.`,
        );
      }
    }
    return placement;
  };

  const checkUniqueIds = async (
    v: { admissionNo?: string | null; apaarId?: string | null; udisePen?: string | null },
    exceptId?: string,
  ) => {
    const clash = async (found: Promise<{ id: string } | null>, message: string): Promise<void> => {
      const row = await found;
      if (row && row.id !== exceptId) throw errors.conflict(message);
    };
    if (v.admissionNo)
      await clash(
        studentsRepo.findByAdmissionNo(ctx.db, v.admissionNo),
        `Admission no. ${v.admissionNo} is already used.`,
      );
    if (v.apaarId)
      await clash(
        studentsRepo.findByApaar(ctx.db, v.apaarId),
        'That APAAR ID belongs to another student.',
      );
    if (v.udisePen)
      await clash(
        studentsRepo.findByPen(ctx.db, v.udisePen),
        'That PEN belongs to another student.',
      );
  };

  const nextAdmissionNo = async (tx: Tx | PlatformContext['db'] = ctx.db) => {
    const max = await studentsRepo.maxNumericAdmissionNo(tx);
    return String((max ?? 0n) + 1n);
  };

  /** Creates or reuses a guardian and links them. Same phone + same name = the same person (siblings). */
  const linkGuardian = async (
    tx: Tx,
    studentId: string,
    g: z.output<typeof GuardianLinkSchema>,
    isPrimary: boolean,
    actorId: string | null,
  ) => {
    let guardianId: string;
    if ('guardianId' in g) {
      if (!(await studentsRepo.findGuardian(tx, g.guardianId))) throw errors.notFound('Guardian');
      guardianId = g.guardianId;
    } else {
      const same = await studentsRepo.findGuardianByPhoneAndName(tx, g.phone, g.name);
      guardianId =
        same?.id ??
        (
          await studentsRepo.createGuardian(
            tx,
            {
              name: g.name,
              phone: g.phone,
              email: g.email ?? null,
              occupation: g.occupation ?? null,
            },
            actorId,
          )
        ).id;
    }
    await studentsRepo.link(tx, { studentId, guardianId, relation: g.relation, isPrimary });
    return guardianId;
  };

  const detailOrFail = async (id: string) => {
    const row = await studentsRepo.findDetail(ctx.db, id);
    if (!row) throw errors.notFound('Student');
    return toDetail(row);
  };

  return {
    async list(q: z.output<typeof StudentListQuerySchema>): Promise<StudentList> {
      const year = await resolveAcademicYear(ctx.db);
      const { total, rows } = await studentsRepo.list(
        ctx.db,
        {
          yearId: year?.id ?? null,
          q: q.q,
          classId: q.classId,
          sectionId: q.sectionId,
          status: q.status,
        },
        q.page,
        q.pageSize,
      );
      return {
        year,
        total,
        page: q.page,
        pageSize: q.pageSize,
        data: rows.map((r) => ({
          id: r.id,
          admissionNo: r.admissionNo,
          name: fullName(r),
          gender: r.gender as StudentList['data'][number]['gender'],
          status: r.status as StudentList['data'][number]['status'],
          placement: r.enrollments[0] ? toPlacement(r.enrollments[0]) : null,
          primaryGuardian: r.guardians[0]
            ? { name: r.guardians[0].guardian.name, phone: r.guardians[0].guardian.phone }
            : null,
        })),
      };
    },

    get: detailOrFail,

    nextAdmissionNo: async () => ({ admissionNo: await nextAdmissionNo() }),

    async lookupGuardians(phone: string) {
      const rows = await studentsRepo.lookupGuardiansByPhone(ctx.db, phone);
      return {
        data: rows.map((g) => ({
          id: g.id,
          name: g.name,
          phone: g.phone,
          students: g.students.map((s) => ({
            id: s.student.id,
            name: fullName(s.student),
            admissionNo: s.student.admissionNo,
          })),
        })),
      };
    },

    /** Admission: student + guardians + this year's section in one transaction. */
    async admit(body: z.output<typeof AdmissionSchema>, meta: AuditRequestMeta) {
      const year = await currentYear();
      const placement = await checkPlacement(
        year.id,
        body.enrollment.sectionId,
        body.enrollment.rollNo,
      );
      const s = body.student;
      await checkUniqueIds({
        admissionNo: body.admissionNo,
        apaarId: s.apaarId,
        udisePen: s.udisePen,
      });
      const primaryIndex = Math.max(
        0,
        body.guardians.findIndex((g) => g.isPrimary),
      );

      const id = await ctx.db.$transaction(async (tx) => {
        const admissionNo = body.admissionNo ?? (await nextAdmissionNo(tx));
        const student = await studentsRepo.createStudent(tx, {
          admissionNo,
          firstName: s.firstName,
          middleName: s.middleName ?? null,
          lastName: s.lastName ?? null,
          gender: s.gender,
          dob: toDate(s.dob),
          bloodGroup: s.bloodGroup ?? null,
          category: s.category ?? null,
          aadhaarLast4: s.aadhaarLast4 ?? null,
          apaarId: s.apaarId ?? null,
          udisePen: s.udisePen ?? null,
          address: s.address ?? null,
          previousSchool: s.previousSchool ?? null,
          admittedOn: toDate(body.admittedOn ?? todayIst()),
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        const linked = new Set<string>();
        for (const [i, g] of body.guardians.entries()) {
          const gid = await linkGuardian(tx, student.id, g, i === primaryIndex, meta.actorId).catch(
            (e: unknown) => {
              // The same person twice in one form (P2002 on the link's primary key).
              if (typeof e === 'object' && e && 'code' in e && e.code === 'P2002') {
                throw errors.conflict('The same guardian is listed twice.');
              }
              throw e;
            },
          );
          linked.add(gid);
        }
        await studentsRepo.upsertEnrollment(
          tx,
          {
            studentId: student.id,
            academicYearId: year.id,
            sectionId: placement.sectionId,
            rollNo: body.enrollment.rollNo ?? null,
          },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'students.student.admit',
          entity: 'student',
          entityId: student.id,
          after: {
            admissionNo,
            name: fullName(student),
            placement: `${placement.classLabel}-${placement.sectionName}`,
            year: year.label,
            guardians: linked.size,
          },
        });
        await ctx.events.publish(tx, 'students.student.admitted', {
          studentId: student.id,
          sectionId: placement.sectionId,
          yearId: year.id,
        });
        return student.id;
      });
      changed();
      return detailOrFail(id);
    },

    async update(id: string, patch: z.output<typeof StudentPatchSchema>, meta: AuditRequestMeta) {
      const existing = await studentsRepo.findStudent(ctx.db, id);
      if (!existing) throw errors.notFound('Student');
      await checkUniqueIds(
        { admissionNo: patch.admissionNo, apaarId: patch.apaarId, udisePen: patch.udisePen },
        id,
      );
      const leaving = patch.status && patch.status !== 'active' && existing.status === 'active';
      const year = await resolveAcademicYear(ctx.db);
      await ctx.db.$transaction(async (tx) => {
        await studentsRepo.updateStudent(tx, id, {
          ...patch,
          dob: patch.dob ? toDate(patch.dob) : undefined,
          admittedOn: patch.admittedOn ? toDate(patch.admittedOn) : undefined,
          leftOn: leaving ? toDate(todayIst()) : patch.status === 'active' ? null : undefined,
          updatedBy: meta.actorId,
        });
        if (year && patch.status) {
          await studentsRepo.setEnrollmentStatus(
            tx,
            id,
            year.id,
            patch.status === 'active' ? 'active' : 'left',
          );
        }
        const fields = describeChange(patch);
        await ctx.audit.record(tx, meta, {
          action: 'students.student.update',
          entity: 'student',
          entityId: id,
          before: {
            admissionNo: existing.admissionNo,
            status: existing.status,
          },
          after: {
            admissionNo: patch.admissionNo ?? existing.admissionNo,
            status: patch.status ?? existing.status,
            fields,
            personalFields: fields.filter((f) => PII_FIELDS.has(f)).length,
          },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /** Put the student in a section for the current year (admit-time placement or a move). */
    async setEnrollment(
      id: string,
      body: z.output<typeof EnrollmentPutSchema>,
      meta: AuditRequestMeta,
    ) {
      if (!(await studentsRepo.findStudent(ctx.db, id))) throw errors.notFound('Student');
      const year = await currentYear();
      const placement = await checkPlacement(year.id, body.sectionId, body.rollNo, id);
      const before = await studentsRepo.findEnrollment(ctx.db, id, year.id);
      await ctx.db.$transaction(async (tx) => {
        await studentsRepo.upsertEnrollment(
          tx,
          {
            studentId: id,
            academicYearId: year.id,
            sectionId: body.sectionId,
            rollNo: body.rollNo ?? null,
          },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'students.enrollment.set',
          entity: 'student',
          entityId: id,
          before: before
            ? {
                placement: `${classLabel(before.section.schoolClass.name, before.section.schoolClass.stream)}-${before.section.name}`,
                rollNo: before.rollNo,
              }
            : null,
          after: {
            placement: `${placement.classLabel}-${placement.sectionName}`,
            rollNo: body.rollNo ?? null,
            year: year.label,
          },
        });
      });
      changed();
      return detailOrFail(id);
    },

    async addGuardian(id: string, g: z.output<typeof GuardianLinkSchema>, meta: AuditRequestMeta) {
      if (!(await studentsRepo.findStudent(ctx.db, id))) throw errors.notFound('Student');
      const current = await studentsRepo.studentGuardians(ctx.db, id);
      if (current.length >= 4) throw errors.conflict('A student can have up to 4 guardians.');
      await ctx.db.$transaction(async (tx) => {
        const makePrimary = g.isPrimary || current.length === 0;
        if (makePrimary) {
          await studentsRepo.clearPrimary(tx, id);
        }
        const gid = await linkGuardian(tx, id, g, makePrimary, meta.actorId).catch((e: unknown) => {
          if (typeof e === 'object' && e && 'code' in e && e.code === 'P2002') {
            throw errors.conflict('That guardian is already linked to this student.');
          }
          throw e;
        });
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.link',
          entity: 'student',
          entityId: id,
          after: { guardianId: gid, relation: g.relation, isPrimary: makePrimary },
        });
      });
      changed();
      return detailOrFail(id);
    },

    async updateGuardian(
      studentId: string,
      guardianId: string,
      body: z.output<typeof GuardianPatchSchema> & {
        relation?: string;
        isPrimary?: boolean;
      },
      meta: AuditRequestMeta,
    ) {
      const links = await studentsRepo.studentGuardians(ctx.db, studentId);
      const link = links.find((l) => l.guardianId === guardianId);
      if (!link) throw errors.notFound('Guardian');
      const { relation, isPrimary, ...fields } = body;
      await ctx.db.$transaction(async (tx) => {
        if (Object.values(fields).some((v) => v !== undefined)) {
          await studentsRepo.updateGuardian(tx, guardianId, { ...fields, updatedBy: meta.actorId });
        }
        if (relation) {
          await studentsRepo.setRelation(tx, studentId, guardianId, relation);
        }
        if (isPrimary) await studentsRepo.setPrimary(tx, studentId, guardianId);
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.update',
          entity: 'student',
          entityId: studentId,
          after: {
            guardianId,
            fields: describeChange({ ...fields, relation, isPrimary }),
          },
        });
      });
      changed();
      return detailOrFail(studentId);
    },

    async removeGuardian(studentId: string, guardianId: string, meta: AuditRequestMeta) {
      const links = await studentsRepo.studentGuardians(ctx.db, studentId);
      const link = links.find((l) => l.guardianId === guardianId);
      if (!link) throw errors.notFound('Guardian');
      if (links.length === 1) {
        throw errors.conflict('A student needs at least one parent or guardian.');
      }
      await ctx.db.$transaction(async (tx) => {
        await studentsRepo.unlink(tx, studentId, guardianId);
        if (link.isPrimary) {
          const next = links.find((l) => l.guardianId !== guardianId)!;
          await studentsRepo.setPrimary(tx, studentId, next.guardianId);
        }
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.unlink',
          entity: 'student',
          entityId: studentId,
          before: { guardianId, relation: link.relation, wasPrimary: link.isPrimary },
        });
      });
      changed();
      return detailOrFail(studentId);
    },
  };
}
