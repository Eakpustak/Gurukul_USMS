import {
  classLabel,
  fullName,
  todayIst,
  type AccessGrantSchema,
  type ClassTeacherPutSchema,
  type TeachingPutSchema,
  type ImportIssue,
  type ImportRowOutcome,
  type StaffCreateSchema,
  type StaffDetail,
  type StaffListQuerySchema,
  type StaffPatchSchema,
  type ConfirmSelf,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, sectionSubjects } from '../../academics/index.js';
import { accounts, createTwoStep } from '../../core-auth/index.js';
import { assignableRoles, setUserRoles } from '../../core-rbac/index.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import { staffRepo } from '../repo/staff.repo.js';
import { parseStaffRow } from './import-rows.js';
import type { StoredRows } from '../../../platform/imports.js';

type DetailRow = NonNullable<Awaited<ReturnType<typeof staffRepo.findDetail>>>;
type AssignmentRow = DetailRow['assignments'][number];

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date) => d.toISOString().slice(0, 10);
const PII_FIELDS = new Set(['dob', 'phone', 'email', 'address']);

const teaches = (a: AssignmentRow) => ({
  sectionId: a.section.id,
  subjectId: a.subject!.id,
  sectionLabel: `${classLabel(a.section.schoolClass.name, a.section.schoolClass.stream)}-${a.section.name}`,
  subjectName: a.subject!.name,
  subjectCode: a.subject!.code,
  yearLabel: a.section.schoolClass.academicYear.label,
});
const isSubject = (a: AssignmentRow) => a.role === 'subject_teacher' && a.subject !== null;

const classTeacherOf = (a: AssignmentRow) => ({
  sectionId: a.section.id,
  label: `${classLabel(a.section.schoolClass.name, a.section.schoolClass.stream)}-${a.section.name}`,
  yearLabel: a.section.schoolClass.academicYear.label,
});

/**
 * Next code in the school's own pattern: after "EMP-007" comes "EMP-008";
 * with no pattern to follow, the next plain number.
 */
export function nextCode(latest: string | null, count: number): string {
  const m = latest ? /^(.*?)(\d+)$/.exec(latest) : null;
  if (!m) return String(count + 1);
  const n = String(Number(m[2]) + 1).padStart(m[2]!.length, '0');
  return `${m[1]}${n}`;
}

export function staffService(ctx: PlatformContext) {
  const twoStep = createTwoStep(ctx);
  const changed = () => ctx.sse.broadcast('staff.changed', {});

  const toDetail = async (r: DetailRow): Promise<StaffDetail> => {
    const login = r.userId ? await accounts.loginInfo(ctx.db, r.userId) : null;
    return {
      id: r.id,
      employeeCode: r.employeeCode,
      firstName: r.firstName,
      middleName: r.middleName,
      lastName: r.lastName,
      name: fullName(r),
      gender: r.gender as StaffDetail['gender'],
      dob: r.dob ? fromDate(r.dob) : null,
      phone: r.phone,
      email: r.email,
      designation: r.designation,
      department: r.department,
      qualification: r.qualification,
      address: r.address,
      joinedOn: fromDate(r.joinedOn),
      status: r.status as StaffDetail['status'],
      login: login
        ? {
            email: login.email,
            status: login.status,
            lastLoginAt: login.lastLoginAt?.toISOString() ?? null,
            mustChangePassword: login.mustChangePassword,
            twoStep: login.totpEnabled,
            roles: login.roles.map((x) => x.role),
          }
        : null,
      classTeacherOf: r.assignments.filter((a) => a.role === 'class_teacher').map(classTeacherOf),
      teaches: r.assignments.filter(isSubject).map(teaches),
    };
  };

  const detailOrFail = async (id: string) => {
    const r = await staffRepo.findDetail(ctx.db, id);
    if (!r) throw errors.notFound('Staff member');
    return toDetail(r);
  };
  const staffOrFail = async (id: string) => {
    const r = await staffRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Staff member');
    return r;
  };
  const assertCodeFree = async (code: string, exceptId?: string) => {
    const other = await staffRepo.findByCode(ctx.db, code);
    if (other && other.id !== exceptId)
      throw errors.conflict(`Employee code ${code} is already used.`);
  };

  /** Dry run: every row checked against the register and the rest of the file. */
  const planImport = async (rows: StoredRows, onDuplicate: 'skip' | 'reject') => {
    const parsed = rows.map((r) => parseStaffRow(r.row, r.raw));
    const existing = await staffRepo.existingCodes(
      ctx.db,
      parsed.flatMap((p) => (p.data?.employeeCode ? [p.data.employeeCode] : [])),
    );
    const seen = new Map<string, number>();
    const outcomes: ImportRowOutcome[] = [];
    const toCreate: Array<NonNullable<(typeof parsed)[number]['data']>> = [];
    for (const p of parsed) {
      const base = { row: p.row, admissionNo: p.code, name: p.name, placement: null };
      if (!p.data) {
        outcomes.push({ ...base, status: 'error', issues: p.issues });
        continue;
      }
      const code = p.data.employeeCode!;
      const issues: ImportIssue[] = [];
      const first = seen.get(code);
      seen.set(code, first ?? p.row);
      if (existing.has(code)) {
        if (onDuplicate === 'skip') {
          outcomes.push({
            ...base,
            status: 'skip',
            issues: [
              {
                row: p.row,
                column: 'Employee Code',
                code: 'exists',
                message: 'Already on staff, skipped',
              },
            ],
          });
          continue;
        }
        issues.push({
          row: p.row,
          column: 'Employee Code',
          code: 'exists',
          message: 'This employee code is already used',
        });
      }
      if (first !== undefined) {
        issues.push({
          row: p.row,
          column: 'Employee Code',
          code: 'duplicate_in_file',
          message: `Same employee code as row ${first}`,
        });
      }
      if (issues.length) outcomes.push({ ...base, status: 'error', issues });
      else {
        outcomes.push({ ...base, status: 'create', issues: [] });
        toCreate.push(p.data);
      }
    }
    return { outcomes, toCreate };
  };

  return {
    async list(q: z.output<typeof StaffListQuerySchema>) {
      const year = await resolveAcademicYear(ctx.db);
      const [{ total, rows }, designations] = await Promise.all([
        staffRepo.list(
          ctx.db,
          { q: q.q, designation: q.designation, status: q.status },
          year?.id ?? null,
          q.page,
          q.pageSize,
        ),
        staffRepo.designations(ctx.db),
      ]);
      return {
        total,
        page: q.page,
        pageSize: q.pageSize,
        designations,
        data: rows.map((r) => ({
          id: r.id,
          employeeCode: r.employeeCode,
          name: fullName(r),
          designation: r.designation,
          department: r.department,
          phone: r.phone,
          status: r.status as 'active' | 'left',
          hasLogin: Boolean(r.userId),
          classTeacherOf: r.assignments
            .filter((a) => a.role === 'class_teacher')
            .map(classTeacherOf),
          teaches: r.assignments.filter(isSubject).map(teaches),
        })),
      };
    },

    get: detailOrFail,

    nextEmployeeCode: async () => ({ employeeCode: await suggestCode() }),

    async create(body: z.output<typeof StaffCreateSchema>, meta: AuditRequestMeta) {
      const code = body.employeeCode ?? (await suggestCode());
      await assertCodeFree(code);
      const id = await ctx.db.$transaction(async (tx) => {
        const s = await staffRepo.create(tx, {
          employeeCode: code,
          firstName: body.firstName,
          middleName: body.middleName ?? null,
          lastName: body.lastName ?? null,
          gender: body.gender,
          dob: body.dob ? toDate(body.dob) : null,
          phone: body.phone ?? null,
          email: body.email ?? null,
          designation: body.designation,
          department: body.department ?? null,
          qualification: body.qualification ?? null,
          address: body.address ?? null,
          joinedOn: toDate(body.joinedOn ?? todayIst()),
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'staff.create',
          entity: 'staff',
          entityId: s.id,
          after: { employeeCode: code, name: fullName(s), designation: s.designation },
        });
        return s.id;
      });
      changed();
      return detailOrFail(id);
    },

    async update(id: string, patch: z.output<typeof StaffPatchSchema>, meta: AuditRequestMeta) {
      const before = await staffOrFail(id);
      if (patch.employeeCode) await assertCodeFree(patch.employeeCode, id);
      const leaving = patch.status === 'left' && before.status === 'active';
      await ctx.db.$transaction(async (tx) => {
        const after = await staffRepo.update(tx, id, {
          ...patch,
          dob: patch.dob === undefined ? undefined : patch.dob ? toDate(patch.dob) : null,
          joinedOn: patch.joinedOn ? toDate(patch.joinedOn) : undefined,
          leftOn: leaving ? toDate(todayIst()) : patch.status === 'active' ? null : undefined,
          updatedBy: meta.actorId,
        });
        if (before.userId) {
          if (leaving) await accounts.disableLogin(tx, before.userId); // former staff can't sign in
          if (fullName(after) !== fullName(before))
            await accounts.renameLogin(tx, before.userId, fullName(after));
        }
        const fields = Object.keys(patch).filter(
          (k) => patch[k as keyof typeof patch] !== undefined,
        );
        await ctx.audit.record(tx, meta, {
          action: 'staff.update',
          entity: 'staff',
          entityId: id,
          before: { status: before.status, designation: before.designation },
          after: {
            status: after.status,
            designation: after.designation,
            fields,
            personalFields: fields.filter((f) => PII_FIELDS.has(f)).length,
            loginDisabled: leaving && Boolean(before.userId),
          },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /* ---------------------------------------------------------- app access */

    roles: async () => ({ data: await assignableRoles(ctx.db) }),

    /** Creates their login with a one-time temporary password (returned once, never stored). */
    async grantAccess(
      id: string,
      body: z.output<typeof AccessGrantSchema>,
      meta: AuditRequestMeta,
    ) {
      const s = await staffOrFail(id);
      if (s.status !== 'active') throw errors.conflict('Only current staff can be given a login.');
      if (s.userId) throw errors.conflict('They already have a login. Reset the password instead.');
      const issued = await ctx.db.$transaction(async (tx) => {
        const login = await accounts.createLogin(tx, { name: fullName(s), email: body.email });
        const roles = await setUserRoles(tx, login.userId, body.roles);
        await staffRepo.update(tx, id, {
          userId: login.userId,
          email: s.email ?? body.email,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'staff.access.grant',
          entity: 'staff',
          entityId: id,
          after: { userId: login.userId, roles },
        });
        return login.temporaryPassword;
      });
      changed();
      return { temporaryPassword: issued, staff: await detailOrFail(id) };
    },

    async setRoles(id: string, roles: string[], meta: AuditRequestMeta) {
      const s = await staffOrFail(id);
      if (!s.userId) throw errors.conflict('They have no login yet.');
      await ctx.db.$transaction(async (tx) => {
        const before = await accounts.loginInfo(tx, s.userId!);
        const after = await setUserRoles(tx, s.userId!, roles);
        await ctx.audit.record(tx, meta, {
          action: 'staff.access.roles',
          entity: 'staff',
          entityId: id,
          before: { roles: before?.roles.map((x) => x.role.key) ?? [] },
          after: { userId: s.userId, roles: after },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /** New temporary password; also re-enables a switched-off login. */
    async resetAccess(id: string, meta: AuditRequestMeta) {
      const s = await staffOrFail(id);
      if (!s.userId) throw errors.conflict('They have no login yet.');
      if (s.status !== 'active') throw errors.conflict('Former staff cannot sign in.');
      const issued = await ctx.db.$transaction(async (tx) => {
        const r = await accounts.resetLogin(tx, s.userId!);
        await ctx.audit.record(tx, meta, {
          action: 'staff.access.reset',
          entity: 'staff',
          entityId: id,
        });
        return r.temporaryPassword;
      });
      changed();
      return { temporaryPassword: issued, staff: await detailOrFail(id) };
    },

    /**
     * Lost phone (ADR-027): a Super Admin confirms who they are and takes the person's
     * authenticator off. A Super Admin's own is reset by EakPustak, never by a colleague.
     */
    async resetTwoStep(id: string, who: Principal, proof: ConfirmSelf, meta: AuditRequestMeta) {
      if (!who.roles.includes('super_admin'))
        throw new AppError('FORBIDDEN', 403, 'Only a Super Admin can do this.', {
          required: 'super_admin',
        });
      const s = await staffOrFail(id);
      if (!s.userId) throw errors.conflict('They have no login.');
      const login = await ctx.db.$transaction((tx) => accounts.loginInfo(tx, s.userId!));
      if (login?.roles.some((r) => r.role.key === 'super_admin'))
        throw errors.conflict('EakPustak resets two-step sign-in for a Super Admin. Contact them.');
      if (!login?.totpEnabled) throw errors.conflict('Their two-step sign-in isn’t on.');
      await twoStep.confirm(who.userId, proof);
      await ctx.db.$transaction(async (tx) => {
        await twoStep.reset(tx, s.userId!);
        await ctx.audit.record(tx, meta, {
          action: 'staff.access.two-step-reset',
          entity: 'staff',
          entityId: id,
          after: { userId: s.userId },
        });
      });
      changed();
      return detailOrFail(id);
    },

    async revokeAccess(id: string, meta: AuditRequestMeta) {
      const s = await staffOrFail(id);
      if (!s.userId) throw errors.conflict('They have no login.');
      await ctx.db.$transaction(async (tx) => {
        await accounts.disableLogin(tx, s.userId!);
        await ctx.audit.record(tx, meta, {
          action: 'staff.access.revoke',
          entity: 'staff',
          entityId: id,
        });
      });
      changed();
      return detailOrFail(id);
    },

    /* -------------------------------------------------------- class teacher */

    async setClassTeacher(
      id: string,
      body: z.output<typeof ClassTeacherPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const s = await staffOrFail(id);
      const year = await resolveAcademicYear(ctx.db);
      if (!year) throw errors.conflict('Set the current academic year first.');
      const sectionIds = [...new Set(body.sectionIds)];
      if (sectionIds.length && s.status !== 'active') {
        throw errors.conflict('Former staff cannot be class teachers.');
      }
      const placements = await Promise.all(
        sectionIds.map((sid) => getSectionPlacement(ctx.db, sid)),
      );
      for (const p of placements) {
        if (!p) throw errors.notFound('Section');
        if (p.yearId !== year.id) throw errors.conflict(`That section isn't in ${year.label}.`);
      }
      const taken = await staffRepo.classTeachersOf(ctx.db, sectionIds, id);
      if (taken[0]) {
        const p = placements.find((x) => x!.sectionId === taken[0]!.sectionId)!;
        throw errors.conflict(
          `${p.classLabel}-${p.sectionName} already has a class teacher (${fullName(taken[0].staff)}). Remove them first.`,
        );
      }
      await ctx.db.$transaction(async (tx) => {
        await staffRepo.replaceClassTeacher(tx, id, year.id, sectionIds, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'staff.class_teacher.set',
          entity: 'staff',
          entityId: id,
          after: {
            year: year.label,
            sections: placements.map((p) => `${p!.classLabel}-${p!.sectionName}`),
          },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /* ------------------------------------------------------ subject teacher */

    /** Replaces the subjects this person teaches this year (section + subject pairs). */
    async setTeaching(
      id: string,
      body: z.output<typeof TeachingPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const s = await staffOrFail(id);
      const year = await resolveAcademicYear(ctx.db);
      if (!year) throw errors.conflict('Set the current academic year first.');
      const pairs = [
        ...new Map(body.assignments.map((p) => [`${p.sectionId}:${p.subjectId}`, p])).values(),
      ];
      if (pairs.length && s.status !== 'active')
        throw errors.conflict('Former staff cannot teach.');

      const labels: string[] = [];
      for (const p of pairs) {
        const place = await getSectionPlacement(ctx.db, p.sectionId);
        if (!place) throw errors.notFound('Section');
        if (place.yearId !== year.id) throw errors.conflict(`That section isn't in ${year.label}.`);
        const subj = (await sectionSubjects(ctx.db, p.sectionId)).find((x) => x.id === p.subjectId);
        if (!subj) {
          throw errors.conflict(
            `${place.classLabel} doesn't take that subject. Add it to the class on the Classes page first.`,
          );
        }
        labels.push(`${place.classLabel}-${place.sectionName} ${subj.code}`);
      }
      const taken = await staffRepo.subjectTeachersOf(ctx.db, pairs, id);
      if (taken[0]) {
        const i = pairs.findIndex(
          (p) => p.sectionId === taken[0]!.sectionId && p.subjectId === taken[0]!.subjectId,
        );
        throw errors.conflict(`${labels[i]} is already taught by ${fullName(taken[0].staff)}.`);
      }
      await ctx.db.$transaction(async (tx) => {
        await staffRepo.replaceTeaching(tx, id, year.id, pairs, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'staff.teaching.set',
          entity: 'staff',
          entityId: id,
          after: { year: year.label, teaches: labels },
        });
      });
      changed();
      return detailOrFail(id);
    },

    /* -------------------------------------------------------------- import */

    planImport,

    async commitImport(
      rows: StoredRows,
      onDuplicate: 'skip' | 'reject',
      meta: AuditRequestMeta,
      ref: { jobId: string; fileSha256: string; templateVersion: string },
    ) {
      const plan = await planImport(rows, onDuplicate);
      const counts = await ctx.db.$transaction(
        async (tx) => {
          for (const d of plan.toCreate) {
            await staffRepo.create(tx, {
              employeeCode: d.employeeCode!,
              firstName: d.firstName,
              middleName: d.middleName ?? null,
              lastName: d.lastName ?? null,
              gender: d.gender,
              dob: d.dob ? toDate(d.dob) : null,
              phone: d.phone ?? null,
              email: d.email ?? null,
              designation: d.designation,
              department: d.department ?? null,
              qualification: d.qualification ?? null,
              address: d.address ?? null,
              joinedOn: toDate(d.joinedOn ?? todayIst()),
              createdBy: meta.actorId,
              updatedBy: meta.actorId,
            });
          }
          const c = {
            created: plan.toCreate.length,
            skipped: plan.outcomes.filter((o) => o.status === 'skip').length,
            errors: plan.outcomes.filter((o) => o.status === 'error').length,
          };
          await ctx.audit.record(tx, meta, {
            action: 'staff.import',
            entity: 'staff',
            after: { ...c, ...ref },
          });
          return c;
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
      if (counts.created) changed();
      return { ...counts, outcomes: plan.outcomes };
    },
  };

  /** Hoisted helper: the next employee code in the school's own pattern. */
  async function suggestCode() {
    const [latest, count] = await Promise.all([
      staffRepo.latestCode(ctx.db),
      staffRepo.count(ctx.db),
    ]);
    return nextCode(latest?.employeeCode ?? null, count);
  }
}
