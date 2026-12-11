import {
  classLabel,
  fullName,
  todayIst,
  type AdmissionSchema,
  type AdmissionData,
  type ImportIssue,
  type DocumentType,
  type DocumentUploadSchema,
  type IdCards,
  type PhotoUploadSchema,
  type PromotionPreview,
  type PromotionSchema,
  type ImportRowOutcome,
  type EnrollmentPutSchema,
  type GuardianLinkSchema,
  type GuardianPatchSchema,
  type Placement,
  type StudentDetail,
  type GuardianAccess,
  type MyChildren,
  type StudentList,
  type StudentListQuerySchema,
  type StudentPatchSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { STUDENTS_PERMISSIONS } from '@usms/shared';
import {
  currentYearContext,
  getAcademicYear,
  getSchoolContact,
  peekNumber,
  takeNumber,
} from '../../core-settings/index.js';
import { parseStudentRow, type RawRow } from './import-rows.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import { studentsRepo } from '../repo/students.repo.js';
import { accounts } from '../../core-auth/index.js';
import { grantPortalRole } from '../../core-rbac/index.js';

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
  photoUrl: null,
  documents: null,
  guardians: r.guardians.map((g) => ({
    id: g.guardian.id,
    name: g.guardian.name,
    phone: g.guardian.phone,
    email: g.guardian.email,
    occupation: g.guardian.occupation,
    relation: g.relation as StudentDetail['guardians'][number]['relation'],
    isPrimary: g.isPrimary,
    appAccess: 'none' as const,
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
    yearLabel = 'the current academic year',
  ) => {
    const placement = await getSectionPlacement(ctx.db, sectionId);
    if (!placement) throw errors.notFound('Section');
    if (placement.yearId !== yearId) {
      throw errors.conflict(`That section isn't in ${yearLabel}.`);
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

  /** Admission numbers follow Settings → Numbering; numbers already in use are skipped. */
  const admissionNumbering = async (db: Tx | PlatformContext['db']) => {
    const year = await currentYearContext(ctx.db);
    if (!year)
      throw new AppError('CONFLICT', 409, 'Set the current academic year in Settings first.');
    const max = await studentsRepo.maxNumericAdmissionNo(db);
    return {
      year,
      opts: {
        exists: async (v: string) => Boolean(await studentsRepo.findByAdmissionNo(db, v)),
        startAfter: max === null ? 0 : Number(max),
      },
    };
  };
  const nextAdmissionNo = async () => {
    const { year, opts } = await admissionNumbering(ctx.db);
    return peekNumber(ctx.db, 'admission', year, opts);
  };
  const takeAdmissionNo = async (tx: Tx) => {
    const { year, opts } = await admissionNumbering(tx);
    return takeNumber(tx, 'admission', year, opts);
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

  /** Creates student + guardians + this year's enrolment. Callers validate and audit. */
  const insertAdmission = async (
    tx: Tx,
    body: z.output<typeof AdmissionSchema>,
    yearId: string,
    sectionId: string,
    actorId: string | null,
  ) => {
    const s = body.student;
    const primaryIndex = Math.max(
      0,
      body.guardians.findIndex((g) => g.isPrimary),
    );
    const admissionNo = body.admissionNo ?? (await takeAdmissionNo(tx));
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
      createdBy: actorId,
      updatedBy: actorId,
    });
    const linked = new Set<string>();
    for (const [i, g] of body.guardians.entries()) {
      const gid = await linkGuardian(tx, student.id, g, i === primaryIndex, actorId).catch(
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
        academicYearId: yearId,
        sectionId,
        rollNo: body.enrollment.rollNo ?? null,
      },
      actorId,
    );
    return { student, admissionNo, guardianCount: linked.size };
  };

  /** 'all', or the section ids an own-class reader may see this year. */
  const visibleSections = async (who: Principal, yearId: string | null) => {
    const scope = scopeFor(who, STUDENTS_PERMISSIONS.studentRead);
    if (scope === 'all') return 'all' as const;
    if (scope === 'own-class' && yearId) return ctx.scopes.ownSections(who.userId, yearId);
    return [] as string[];
  };

  /** Profile with signed links. Documents only for people who manage students (office). */
  const detailOrFail = async (id: string, withDocuments = true) => {
    const row = await studentsRepo.findDetail(ctx.db, id);
    if (!row) throw errors.notFound('Student');
    const base = toDetail(row);
    const logins = await accounts.statuses(
      ctx.db,
      row.guardians.flatMap((g) => (g.guardian.userId ? [g.guardian.userId] : [])),
    );
    const access = (userId: string | null) => {
      const s = userId ? logins.get(userId) : undefined;
      return s === 'active' ? ('on' as const) : s ? ('off' as const) : ('none' as const);
    };
    return {
      ...base,
      guardians: base.guardians.map((g, i) => ({
        ...g,
        appAccess: access(row.guardians[i]!.guardian.userId),
      })),
      photoUrl: row.photoFileId ? ctx.files.link(row.photoFileId) : null,
      documents: withDocuments
        ? row.documents
            .filter((d) => !d.file.deletedAt)
            .map((d) => ({
              id: d.id,
              type: d.type as DocumentType,
              title: d.title,
              fileName: d.file.originalName,
              mime: d.file.mime,
              size: d.file.size,
              uploadedAt: d.createdAt.toISOString(),
              url: ctx.files.link(d.fileId),
              downloadUrl: ctx.files.link(d.fileId, true),
            }))
        : null,
    };
  };

  /**
   * Dry run for a bulk import: parse, validate and check every row against the register and
   * against the other rows. Writes nothing.
   */
  const planImport = async (
    rows: Array<{ row: number; raw: RawRow }>,
    onDuplicate: 'skip' | 'reject',
  ) => {
    const year = await currentYear();
    const classes = await listYearClasses(ctx.db, year.id);
    const parsed = rows.map((r) => parseStudentRow(r.row, r.raw, classes));
    const ok = parsed.flatMap((p) => (p.admission ? [p.admission] : []));
    const existing = await studentsRepo.existingIds(ctx.db, {
      admissionNos: ok.map((a) => a.admissionNo!),
      apaarIds: ok.flatMap((a) => (a.student.apaarId ? [a.student.apaarId] : [])),
      pens: ok.flatMap((a) => (a.student.udisePen ? [a.student.udisePen] : [])),
    });
    const taken = await studentsRepo.takenRolls(ctx.db, [
      ...new Set(ok.map((a) => a.enrollment.sectionId)),
    ]);

    const seen = {
      adm: new Map<string, number>(),
      apaar: new Map<string, number>(),
      pen: new Map<string, number>(),
      roll: new Map<string, number>(),
    };
    const outcomes: ImportRowOutcome[] = [];
    const toCreate: Array<{ row: number; admission: AdmissionData }> = [];
    for (const p of parsed) {
      const base = { row: p.row, admissionNo: p.admissionNo, name: p.name, placement: p.placement };
      const a = p.admission;
      if (!a) {
        outcomes.push({ ...base, status: 'error', issues: p.issues });
        continue;
      }
      const issues: ImportIssue[] = [];
      const add = (column: string, code: string, message: string) =>
        issues.push({ row: p.row, column, code, message });
      const adm = a.admissionNo!;
      const dupRow = seen.adm.get(adm);
      seen.adm.set(adm, dupRow ?? p.row);
      if (existing.admissionNos.has(adm)) {
        if (onDuplicate === 'skip') {
          outcomes.push({
            ...base,
            status: 'skip',
            issues: [
              {
                row: p.row,
                column: 'Admission No',
                code: 'exists',
                message: 'Already in the register, skipped',
              },
            ],
          });
          continue;
        }
        add('Admission No', 'exists', 'This admission no. is already in the register');
      }
      if (dupRow !== undefined)
        add('Admission No', 'duplicate_in_file', `Same admission no. as row ${dupRow}`);
      const once = (
        map: Map<string, number>,
        value: string | null | undefined,
        inDb: Set<string>,
        column: string,
      ) => {
        if (!value) return;
        if (inDb.has(value)) add(column, 'exists', `Already belongs to another student`);
        const other = map.get(value);
        if (other !== undefined) add(column, 'duplicate_in_file', `Same as row ${other}`);
        else map.set(value, p.row);
      };
      once(seen.apaar, a.student.apaarId, existing.apaarIds, 'APAAR ID');
      once(seen.pen, a.student.udisePen, existing.pens, 'UDISE PEN');
      if (a.enrollment.rollNo) {
        const key = `${a.enrollment.sectionId}:${a.enrollment.rollNo}`;
        if (taken.has(key)) add('Roll No', 'exists', `Roll no. is already taken in ${p.placement}`);
        const other = seen.roll.get(key);
        if (other !== undefined)
          add('Roll No', 'duplicate_in_file', `Same roll no. and section as row ${other}`);
        else seen.roll.set(key, p.row);
      }
      if (issues.length) outcomes.push({ ...base, status: 'error', issues });
      else {
        outcomes.push({ ...base, status: 'create', issues: [] });
        toCreate.push({ row: p.row, admission: a });
      }
    }
    return { year, outcomes, toCreate };
  };

  return {
    async list(q: z.output<typeof StudentListQuerySchema>, who: Principal): Promise<StudentList> {
      const year = await resolveAcademicYear(ctx.db);
      const visible = await visibleSections(who, year?.id ?? null);
      const sectionLabels =
        visible === 'all'
          ? []
          : (await Promise.all(visible.map((id) => getSectionPlacement(ctx.db, id)))).flatMap(
              (p) => (p ? [{ id: p.sectionId, label: `${p.classLabel}-${p.sectionName}` }] : []),
            );
      const scope = {
        kind: visible === 'all' ? ('all' as const) : ('own-class' as const),
        sections: sectionLabels.sort((x, y) => x.label.localeCompare(y.label)),
      };
      if (visible !== 'all' && (!year || visible.length === 0)) {
        return { year, total: 0, page: q.page, pageSize: q.pageSize, data: [], scope };
      }
      const start = year ? (await getAcademicYear(ctx.db, year.id))?.startDate : undefined;
      const { total, rows } = await studentsRepo.list(
        ctx.db,
        {
          yearId: year?.id ?? null,
          ...(start ? { joiningAfter: new Date(`${start}T00:00:00Z`) } : {}),
          q: q.q,
          classId: q.classId,
          sectionId: q.sectionId,
          status: q.status,
          onlySections: visible === 'all' ? undefined : visible,
        },
        q.page,
        q.pageSize,
      );
      return {
        year,
        scope,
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
          photoUrl: r.photoFileId ? ctx.files.link(r.photoFileId) : null,
          primaryGuardian: r.guardians[0]
            ? { name: r.guardians[0].guardian.name, phone: r.guardians[0].guardian.phone }
            : null,
        })),
      };
    },

    /** Outside the caller's scope the student simply doesn't exist (no leaking who studies here). */
    async get(id: string, who: Principal) {
      const year = await resolveAcademicYear(ctx.db);
      const visible = await visibleSections(who, year?.id ?? null);
      if (
        visible !== 'all' &&
        (!year || !(await studentsRepo.isEnrolledIn(ctx.db, id, year.id, visible)))
      ) {
        throw errors.notFound('Student');
      }
      return detailOrFail(id, who.permissions.has(STUDENTS_PERMISSIONS.studentManage));
    },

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
      const id = await this.admitInto(year, body, meta);
      return detailOrFail(id);
    },

    /**
     * Admission into a given year (the current one, or a later one for admissions, slice 3 of
     * admissions.md). `then` runs in the same transaction with the new student's id.
     */
    async admitInto(
      year: { id: string; label: string },
      body: z.output<typeof AdmissionSchema>,
      meta: AuditRequestMeta,
      then?: (tx: Tx, studentId: string) => Promise<void>,
    ): Promise<string> {
      const placement = await checkPlacement(
        year.id,
        body.enrollment.sectionId,
        body.enrollment.rollNo,
        undefined,
        year.label,
      );
      const s = body.student;
      await checkUniqueIds({
        admissionNo: body.admissionNo,
        apaarId: s.apaarId,
        udisePen: s.udisePen,
      });
      const id = await ctx.db.$transaction(async (tx) => {
        const { student, admissionNo, guardianCount } = await insertAdmission(
          tx,
          body,
          year.id,
          placement.sectionId,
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
            guardians: guardianCount,
          },
        });
        await ctx.events.publish(tx, 'students.student.admitted', {
          studentId: student.id,
          sectionId: placement.sectionId,
          yearId: year.id,
        });
        if (then) await then(tx, student.id);
        return student.id;
      });
      changed();
      return id;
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
      const current = await studentsRepo.findGuardian(ctx.db, guardianId);
      await ctx.db.$transaction(async (tx) => {
        if (Object.values(fields).some((v) => v !== undefined)) {
          await studentsRepo.updateGuardian(tx, guardianId, { ...fields, updatedBy: meta.actorId });
        }
        // Their parent-app login follows the record: new number → old sessions end.
        if (current?.userId) {
          if (fields.phone && fields.phone !== current.phone) {
            await accounts.changeLoginPhone(tx, current.userId, fields.phone);
          }
          if (fields.name && fields.name !== current.name) {
            await accounts.renameLogin(tx, current.userId, fields.name);
          }
          if (fields.email !== undefined && (fields.email ?? null) !== current.email) {
            await accounts.changeLoginEmail(
              tx,
              current.userId,
              fields.email?.toLowerCase() ?? null,
            );
          }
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

    /**
     * Parent app on: a login with the parent role, linked to this guardian, using whatever the
     * school allows (Settings → Parent sign-in): mobile + code, email + code, password (with
     * their email or mobile).
     * The office vouches for the guardian by doing this; sign-in proves the phone / email.
     */
    async grantGuardianAccess(guardianId: string, meta: AuditRequestMeta): Promise<GuardianAccess> {
      const g = await studentsRepo.findGuardian(ctx.db, guardianId);
      if (!g) throw errors.notFound('Guardian');
      const status = g.userId ? (await accounts.statuses(ctx.db, [g.userId])).get(g.userId) : null;
      if (status === 'active') throw errors.conflict('The parent app is already on for them.');
      const methods = await accounts.parentLoginMethods(ctx.db);
      // Only an email code needs an email; codes by text and passwords work with the mobile.
      const emailOnly = methods.every((m) => m === 'email_otp');
      if (emailOnly && !g.email) {
        throw errors.conflict(
          'Parents sign in with email at this school. Add an email for them first.',
        );
      }
      const email = g.email?.toLowerCase() ?? null;
      const input = {
        name: g.name,
        phone: g.phone,
        email,
        withPassword: methods.includes('email_password'),
      };
      const temporaryPassword = await ctx.db.$transaction(async (tx) => {
        let userId = g.userId;
        let password: string | null;
        if (userId && status) {
          password = (await accounts.enableParentLogin(tx, userId, input)).temporaryPassword;
        } else {
          const login = await accounts.createParentLogin(tx, input);
          userId = login.userId;
          password = login.temporaryPassword;
          await studentsRepo.updateGuardian(tx, guardianId, { userId, updatedBy: meta.actorId });
        }
        await grantPortalRole(tx, userId, 'parent');
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.access.grant',
          entity: 'guardian',
          entityId: guardianId,
          after: { userId, reenabled: Boolean(status), methods, password: Boolean(password) },
        });
        return password;
      });
      changed();
      return { guardianId, appAccess: 'on', temporaryPassword, email };
    },

    /** A new one-time password for a parent (schools that allow password sign-in). */
    async resetGuardianPassword(
      guardianId: string,
      meta: AuditRequestMeta,
    ): Promise<GuardianAccess> {
      const g = await studentsRepo.findGuardian(ctx.db, guardianId);
      if (!g) throw errors.notFound('Guardian');
      const status = g.userId ? (await accounts.statuses(ctx.db, [g.userId])).get(g.userId) : null;
      if (status !== 'active') throw errors.conflict('Turn the parent app on first.');
      if (!(await accounts.parentLoginMethods(ctx.db)).includes('email_password')) {
        throw errors.conflict('Parents at this school don’t sign in with a password.');
      }
      const temporaryPassword = await ctx.db.$transaction(async (tx) => {
        // Keep the login's email in step with the record (it may sign in with either).
        await accounts.changeLoginEmail(tx, g.userId!, g.email?.toLowerCase() ?? null);
        const { temporaryPassword } = await accounts.resetLogin(tx, g.userId!);
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.access.password',
          entity: 'guardian',
          entityId: guardianId,
          after: { userId: g.userId },
        });
        return temporaryPassword;
      });
      changed();
      return {
        guardianId,
        appAccess: 'on',
        temporaryPassword,
        email: g.email?.toLowerCase() ?? null,
      };
    },

    /** Parent app off: sign-in blocked and every session ended. The link is kept for later. */
    async revokeGuardianAccess(
      guardianId: string,
      meta: AuditRequestMeta,
    ): Promise<GuardianAccess> {
      const g = await studentsRepo.findGuardian(ctx.db, guardianId);
      if (!g) throw errors.notFound('Guardian');
      const status = g.userId ? (await accounts.statuses(ctx.db, [g.userId])).get(g.userId) : null;
      if (status !== 'active') throw errors.conflict('The parent app is not on for them.');
      await ctx.db.$transaction(async (tx) => {
        await accounts.disableLogin(tx, g.userId!);
        await ctx.audit.record(tx, meta, {
          action: 'students.guardian.access.revoke',
          entity: 'guardian',
          entityId: guardianId,
          after: { userId: g.userId },
        });
      });
      changed();
      return { guardianId, appAccess: 'off', temporaryPassword: null, email: null };
    },

    /** The signed-in parent's children: only students linked to their own guardian record. */
    async myChildren(who: Principal): Promise<MyChildren> {
      const g = await studentsRepo.myChildren(ctx.db, who.userId);
      return {
        guardianName: g?.name ?? null,
        data: (g?.students ?? []).map(({ relation, student: s }) => {
          const e = s.enrollments[0];
          const p = e ? toPlacement(e) : null;
          return {
            id: s.id,
            name: fullName(s),
            firstName: s.firstName,
            admissionNo: s.admissionNo,
            relation: relation as MyChildren['data'][number]['relation'],
            classLabel: p?.classLabel ?? null,
            sectionName: p?.sectionName ?? null,
            sectionId: p?.sectionId ?? null,
            rollNo: p?.rollNo ?? null,
            photoUrl: s.photoFileId ? ctx.files.link(s.photoFileId) : null,
          };
        }),
      };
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

    /* -------------------------------------------------------------- import */

    planImport,

    /**
     * Commit: re-validates against the register as it is *now*, then admits every row that is
     * still valid in one transaction (all or nothing). One audit entry for the whole import.
     */
    async commitImport(
      rows: Array<{ row: number; raw: RawRow }>,
      onDuplicate: 'skip' | 'reject',
      meta: AuditRequestMeta,
      ref: { jobId: string; fileSha256: string; templateVersion: string },
    ) {
      const plan = await planImport(rows, onDuplicate);
      const created = await ctx.db.$transaction(
        async (tx) => {
          for (const c of plan.toCreate) {
            await insertAdmission(
              tx,
              c.admission,
              plan.year.id,
              c.admission.enrollment.sectionId,
              meta.actorId,
            );
          }
          const counts = {
            created: plan.toCreate.length,
            skipped: plan.outcomes.filter((o) => o.status === 'skip').length,
            errors: plan.outcomes.filter((o) => o.status === 'error').length,
          };
          await ctx.audit.record(tx, meta, {
            action: 'students.student.import',
            entity: 'student',
            after: { ...counts, year: plan.year.label, ...ref },
          });
          if (counts.created) {
            await ctx.events.publish(tx, 'students.student.imported', {
              count: counts.created,
              yearId: plan.year.id,
              jobId: ref.jobId,
            });
          }
          return counts;
        },
        // Up to 2,000 admissions in one go.
        { timeout: 120_000, maxWait: 10_000 },
      );
      if (created.created) changed();
      return { ...created, outcomes: plan.outcomes };
    },

    /* ----------------------------------------------------------- promotion */

    /** A section's students with a suggested next step for each (nothing is saved). */
    async promotionPreview(sectionId: string, toYearId: string): Promise<PromotionPreview> {
      const src = await getSectionPlacement(ctx.db, sectionId);
      if (!src) throw errors.notFound('Section');
      const [from, to] = await Promise.all([
        getAcademicYear(ctx.db, src.yearId),
        getAcademicYear(ctx.db, toYearId),
      ]);
      if (!from || !to) throw errors.notFound('Academic year');
      if (to.startDate <= from.startDate) {
        throw errors.conflict(`Promote forward only: ${to.label} starts before ${from.label}.`);
      }
      const targets = await listYearClasses(ctx.db, to.id);
      const roster = await studentsRepo.sectionRoster(ctx.db, sectionId);
      const already = new Map(
        (
          await studentsRepo.enrollmentsIn(
            ctx.db,
            roster.map((e) => e.student.id),
            to.id,
          )
        ).map((e) => [e.studentId, toPlacement(e)]),
      );

      const repeat =
        targets.find((c) => c.name === src.className && c.stream === src.stream) ?? null;
      const higher = targets.filter((c) => c.sortOrder > src.sortOrder);
      const nextOrder = higher.length ? Math.min(...higher.map((c) => c.sortOrder)) : null;
      const nextOptions = higher.filter((c) => c.sortOrder === nextOrder);
      // One obvious next class, or the same stream one step up; otherwise the user picks a stream.
      const next =
        nextOptions.length === 1
          ? nextOptions[0]!
          : (nextOptions.find((c) => c.stream && c.stream === src.stream) ?? null);
      const sectionIn = (c: (typeof targets)[number] | null) =>
        c?.sections.find((x) => x.name === src.sectionName)?.id ??
        (c?.sections.length === 1 ? c.sections[0]!.id : null);
      const topOfLadder = nextOptions.length === 0;

      return {
        from: {
          yearId: from.id,
          yearLabel: from.label,
          classId: src.classId,
          classLabel: src.classLabel,
          sectionName: src.sectionName,
        },
        to: { yearId: to.id, yearLabel: to.label },
        targets: targets.map((c) => ({
          classId: c.id,
          label: c.label,
          sortOrder: c.sortOrder,
          sections: c.sections,
        })),
        repeatClassId: repeat?.id ?? null,
        nextClassId: next?.id ?? null,
        students: roster.map((e) => {
          const placed = already.get(e.student.id);
          return {
            studentId: e.student.id,
            name: fullName(e.student),
            admissionNo: e.student.admissionNo,
            rollNo: e.rollNo,
            alreadyIn: placed ? `${placed.classLabel}-${placed.sectionName}` : null,
            suggestion: topOfLadder
              ? { action: 'graduate' as const, sectionId: null }
              : { action: 'promote' as const, sectionId: sectionIn(next) },
          };
        }),
      };
    },

    /**
     * Moves students into the next year in one transaction. The old year's enrolment is kept
     * (marked promoted / detained / left) so class history stays intact. All or nothing.
     */
    async promote(body: z.output<typeof PromotionSchema>, meta: AuditRequestMeta) {
      const [from, to] = await Promise.all([
        getAcademicYear(ctx.db, body.fromYearId),
        getAcademicYear(ctx.db, body.toYearId),
      ]);
      if (!from || !to) throw errors.notFound('Academic year');
      if (to.startDate <= from.startDate) {
        throw errors.conflict(`Promote forward only: ${to.label} starts before ${from.label}.`);
      }
      const items = [...new Map(body.items.map((i) => [i.studentId, i])).values()];
      const ids = items.map((i) => i.studentId);
      const [current, next] = await Promise.all([
        studentsRepo.enrollmentsIn(ctx.db, ids, from.id),
        studentsRepo.enrollmentsIn(ctx.db, ids, to.id),
      ]);
      const cur = new Map(current.map((e) => [e.studentId, e]));
      const placedNext = new Set(next.map((e) => e.studentId));
      const sectionIds = [...new Set(items.flatMap((i) => (i.sectionId ? [i.sectionId] : [])))];
      const targets = new Map(
        (await Promise.all(sectionIds.map((id) => getSectionPlacement(ctx.db, id)))).flatMap((p) =>
          p ? [[p.sectionId, p] as const] : [],
        ),
      );

      const problems: Array<{ path: string; message: string }> = [];
      items.forEach((it, i) => {
        const e = cur.get(it.studentId);
        const who = e ? fullName(e.student) : 'A student';
        const say = (message: string) =>
          problems.push({ path: `items.${i}`, message: `${who}: ${message}` });
        if (!e || e.status !== 'active' || e.student.status !== 'active') {
          return say(`isn't an active student in ${from.label}`);
        }
        if (placedNext.has(it.studentId)) return say(`is already placed in ${to.label}`);
        if (it.action === 'promote' || it.action === 'detain') {
          const t = it.sectionId ? targets.get(it.sectionId) : undefined;
          if (!t) return say('choose a class and section');
          if (t.yearId !== to.id) return say(`that section isn't in ${to.label}`);
          const srcClass = e.section.schoolClass;
          if (it.action === 'promote' && t.sortOrder <= srcClass.sortOrder) {
            return say('promotion has to go to a higher class (use "Repeat class" to stay)');
          }
          if (
            it.action === 'detain' &&
            (t.className !== srcClass.name || t.stream !== srcClass.stream)
          ) {
            return say('"Repeat class" keeps the same class');
          }
        }
      });
      if (problems.length) {
        throw new AppError('VALIDATION_ERROR', 400, problems[0]!.message, { errors: problems });
      }

      const counts = { promoted: 0, detained: 0, left: 0, graduated: 0 };
      const added = new Map<string, Array<{ studentId: string; name: string }>>();
      const today = toDate(todayIst());
      await ctx.db.$transaction(
        async (tx) => {
          for (const it of items) {
            const e = cur.get(it.studentId)!;
            if (it.action === 'promote' || it.action === 'detain') {
              await studentsRepo.createEnrollment(
                tx,
                {
                  studentId: it.studentId,
                  academicYearId: to.id,
                  sectionId: it.sectionId!,
                  rollNo: null,
                },
                meta.actorId,
              );
              await studentsRepo.setEnrollmentStatusById(
                tx,
                e.id,
                it.action === 'promote' ? 'promoted' : 'detained',
                meta.actorId,
              );
              const list = added.get(it.sectionId!) ?? [];
              list.push({ studentId: it.studentId, name: fullName(e.student) });
              added.set(it.sectionId!, list);
              counts[it.action === 'promote' ? 'promoted' : 'detained']++;
            } else {
              await studentsRepo.updateStudent(tx, it.studentId, {
                status: it.action === 'leave' ? 'left' : 'graduated',
                leftOn: today,
                updatedBy: meta.actorId,
              });
              await studentsRepo.setEnrollmentStatusById(
                tx,
                e.id,
                it.action === 'leave' ? 'left' : 'promoted',
                meta.actorId,
              );
              counts[it.action === 'leave' ? 'left' : 'graduated']++;
            }
          }
          if (body.renumber) {
            for (const [sectionId, list] of added) {
              let roll = await studentsRepo.maxRoll(tx, sectionId);
              for (const s of list.sort((a, b) => a.name.localeCompare(b.name))) {
                await studentsRepo.setRoll(tx, s.studentId, to.id, ++roll);
              }
            }
          }
          await ctx.audit.record(tx, meta, {
            action: 'students.promotion',
            entity: 'student',
            after: { from: from.label, to: to.label, ...counts, renumbered: body.renumber },
          });
          await ctx.events.publish(tx, 'students.promoted', {
            fromYearId: from.id,
            toYearId: to.id,
            studentIds: ids,
          });
        },
        { timeout: 60_000 },
      );
      changed();
      return counts;
    },

    /* -------------------------------------------------- photo, documents */

    async setPhoto(id: string, body: z.output<typeof PhotoUploadSchema>, meta: AuditRequestMeta) {
      const s = await studentsRepo.findStudent(ctx.db, id);
      if (!s) throw errors.notFound('Student');
      await ctx.db.$transaction(async (tx) => {
        const file = await ctx.files.store(tx, {
          data: Buffer.from(body.file, 'base64'),
          fileName: body.fileName,
          kind: 'image',
          ownerType: 'student',
          ownerId: id,
          actorId: meta.actorId,
        });
        if (s.photoFileId) await ctx.files.remove(tx, s.photoFileId);
        await studentsRepo.setPhoto(tx, id, file.id, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'students.photo.set',
          entity: 'student',
          entityId: id,
          after: { fileId: file.id, size: file.size },
        });
      });
      changed();
      return detailOrFail(id);
    },

    async removePhoto(id: string, meta: AuditRequestMeta) {
      const s = await studentsRepo.findStudent(ctx.db, id);
      if (!s) throw errors.notFound('Student');
      if (s.photoFileId) {
        await ctx.db.$transaction(async (tx) => {
          await ctx.files.remove(tx, s.photoFileId!);
          await studentsRepo.setPhoto(tx, id, null, meta.actorId);
          await ctx.audit.record(tx, meta, {
            action: 'students.photo.remove',
            entity: 'student',
            entityId: id,
          });
        });
        changed();
      }
      return detailOrFail(id);
    },

    async addDocument(
      id: string,
      body: z.output<typeof DocumentUploadSchema>,
      meta: AuditRequestMeta,
    ) {
      if (!(await studentsRepo.findStudent(ctx.db, id))) throw errors.notFound('Student');
      await ctx.db.$transaction(async (tx) => {
        const file = await ctx.files.store(tx, {
          data: Buffer.from(body.file, 'base64'),
          fileName: body.fileName,
          kind: 'document',
          ownerType: 'student',
          ownerId: id,
          actorId: meta.actorId,
        });
        const doc = await studentsRepo.addDocument(tx, {
          studentId: id,
          fileId: file.id,
          type: body.type,
          title: body.title ?? null,
          uploadedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'students.document.add',
          entity: 'student',
          entityId: id,
          after: { documentId: doc.id, type: body.type, size: file.size, sha256: file.sha256 },
        });
      });
      changed();
      return detailOrFail(id);
    },

    async removeDocument(id: string, documentId: string, meta: AuditRequestMeta) {
      const doc = await studentsRepo.findDocument(ctx.db, id, documentId);
      if (!doc) throw errors.notFound('Document');
      await ctx.db.$transaction(async (tx) => {
        await studentsRepo.deleteDocument(tx, doc.id);
        await ctx.files.remove(tx, doc.fileId);
        await ctx.audit.record(tx, meta, {
          action: 'students.document.remove',
          entity: 'student',
          entityId: id,
          before: { documentId: doc.id, type: doc.type },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /* ------------------------------------------------------------ ID cards */

    async idCards(sectionId: string): Promise<IdCards> {
      const placement = await getSectionPlacement(ctx.db, sectionId);
      if (!placement) throw errors.notFound('Section');
      const year = await getAcademicYear(ctx.db, placement.yearId);
      if (!year) throw errors.notFound('Academic year');
      const [school, rows] = await Promise.all([
        getSchoolContact(ctx.db, ctx.config.SCHOOL_NAME),
        studentsRepo.cardRows(ctx.db, sectionId, year.id),
      ]);
      return {
        school,
        year: { label: year.label, validTill: year.endDate },
        placement: `${placement.classLabel}-${placement.sectionName}`,
        cards: rows.map((e) => ({
          studentId: e.student.id,
          name: fullName(e.student),
          admissionNo: e.student.admissionNo,
          rollNo: e.rollNo,
          dob: fromDate(e.student.dob),
          bloodGroup: e.student.bloodGroup,
          guardianName: e.student.guardians[0]?.guardian.name ?? null,
          guardianPhone: e.student.guardians[0]?.guardian.phone ?? null,
          address: e.student.address,
          photoUrl: e.student.photoFileId ? ctx.files.link(e.student.photoFileId) : null,
        })),
      };
    },
  };
}
