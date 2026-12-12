import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import {
  CATEGORY_LABEL,
  CERTIFICATES_PERMISSIONS as P,
  CERTIFICATE_PREFIX,
  CERTIFICATE_TYPE_LABEL,
  CertificateContentSchema,
  FeeDetailsStoredSchema,
  TcDetailsStoredSchema,
  financialYearPeriod,
  formatPaise,
  shortName,
  todayIst,
  type Certificate,
  type CertificateContent,
  type CertificateCreateSchema,
  type CertificateDues,
  type CertificateList,
  type CertificateListQuerySchema,
  type CertificatePreview,
  type CertificateType,
  type CertificateVerify,
  type FeeDetails,
  type FeePeriod,
  type TcAuto,
  type TcDetails,
} from '@usms/shared';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { sectionSubjects } from '../../academics/index.js';
import { attendanceTotals } from '../../attendance/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import {
  getAcademicYear,
  getSchoolContact,
  listAcademicYears,
  resolveAcademicYear,
} from '../../core-settings/index.js';
import { feesPaid, transferDues } from '../../fees/index.js';
import {
  certificateStudent,
  markStudentLeft,
  type CertificateStudent,
} from '../../students/index.js';
import { certificatesRepo as repo, type CertificateRow } from '../repo/certificates.repo.js';

type Create = z.output<typeof CertificateCreateSchema>;
type ListQuery = z.output<typeof CertificateListQuerySchema>;
type Year = { id: string; label: string };
type Extra = {
  purpose: string | null;
  conduct: string | null;
  remark: string | null;
  leftOn: string | null;
  details: TcDetails | null;
  /** `tuitionHeadIds` null: not chosen yet (a preview). */
  fee: (Omit<FeeDetails, 'tuitionHeadIds'> & { tuitionHeadIds: string[] | null }) | null;
};
const NO_EXTRA: Extra = {
  purpose: null,
  conduct: null,
  remark: null,
  leftOn: null,
  details: null,
  fee: null,
};

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

/** What the audit log keeps: never the student's name or details. */
const auditOf = (c: CertificateRow) => ({
  type: c.type,
  status: c.status,
  number: c.number,
  studentId: c.studentId,
  academicYearId: c.academicYearId,
  ...(c.type === 'tc' ? { leftOn: ymd(c.leftOn) } : {}),
});

/** `BC/2026-27/0001` (certificates.md §13 (5)). */
const numberOf = (type: CertificateType, yearLabel: string, seq: number) =>
  `${CERTIFICATE_PREFIX[type]}/${yearLabel}/${String(seq).padStart(4, '0')}`;

/** Random, unguessable code for the QR (§13 (9)). */
const newCode = () => randomBytes(16).toString('base64url');

/** A row's fields as stored. */
const extraOf = (r: CertificateRow): Extra => ({
  purpose: r.purpose,
  conduct: r.conduct,
  remark: r.remark,
  leftOn: ymd(r.leftOn),
  details: r.type === 'tc' && r.details ? TcDetailsStoredSchema.parse(r.details) : null,
  fee: r.type === 'fee' && r.details ? FeeDetailsStoredSchema.parse(r.details) : null,
});

/**
 * What a certificate would print now (without the TC's own records), or why it can't be made
 * (§13 (7), (12)). Bonafide: enrolled and active this year. Character and TC: any enrolment.
 */
function baseContent(
  s: CertificateStudent,
  type: CertificateType,
  year: Year,
  x: Extra,
): CertificateContent | string {
  const parentRel = (relation: string): 'son' | 'daughter' | 'ward' =>
    relation === 'father' || relation === 'mother'
      ? s.gender === 'male'
        ? 'son'
        : s.gender === 'female'
          ? 'daughter'
          : 'ward'
      : 'ward';
  const parent = s.parent ? { relation: parentRel(s.parent.relation), name: s.parent.name } : null;
  let classLabel: string | null;
  if (type === 'bonafide') {
    const e = s.enrolments.find((e) => e.yearId === year.id);
    if (s.status !== 'active' || !e || e.status !== 'active')
      return `A bonafide certificate is only for a student studying here in ${year.label}.`;
    classLabel = `${e.classLabel} ${e.sectionName}`;
  } else {
    const last = s.enrolments[0];
    if (!last) return 'This student has never been placed in a class.';
    classLabel = last.classLabel;
  }
  if (type === 'tc') {
    if (!['active', 'left', 'graduated'].includes(s.status))
      return 'A transfer certificate is for a student studying here or who has left.';
    if (x.leftOn && x.leftOn < s.admittedOn)
      return 'The leaving date is before the student was admitted.';
    if (x.leftOn && x.leftOn > todayIst()) return 'The leaving date can’t be in the future.';
  }
  return CertificateContentSchema.parse({
    studentName: s.name,
    gender: s.gender,
    dob: s.dob,
    admissionNo: s.admissionNo,
    parent,
    classLabel,
    yearLabel: year.label,
    admittedOn: s.admittedOn,
    leftOn: type === 'character' ? s.leftOn : type === 'tc' ? x.leftOn : null,
    purpose: x.purpose,
    conduct: x.conduct,
    remark: x.remark,
    tc: null,
    fee: null,
  });
}

/** Certificates (certificates.md): office requests, principal issues; public verify. */
export function certificatesService(ctx: PlatformContext) {
  const db = ctx.db;

  async function currentYear(q: Db) {
    const y = await resolveAcademicYear(q);
    if (!y) throw errors.conflict('Set up the current academic year first.');
    return y;
  }

  /** A fee certificate's period (§13 (20)): a financial year or an academic year. */
  async function periodOf(f: { fy?: number | null; yearId?: string | null }): Promise<FeePeriod> {
    if (f.fy) {
      const p = financialYearPeriod(f.fy);
      if (p.from > todayIst()) throw errors.conflict(`${p.label} hasn’t started yet.`);
      return p;
    }
    const y = f.yearId ? await getAcademicYear(db, f.yearId) : null;
    if (!y) throw errors.notFound('Academic year');
    return { kind: 'academic', label: y.label, from: y.startDate, to: y.endDate };
  }

  /** The enrolment a TC's records come from: the student's last one. */
  const tcYear = (s: CertificateStudent) => s.enrolments[0] ?? null;

  /** Fees owed by the leaving date (§13 (13)); null when fees aren't kept here. */
  async function duesOf(q: Db | Tx, s: CertificateStudent, leftOn: string) {
    const e = tcYear(s);
    if (!e || !ctx.registry.isEnabled('fees')) return null;
    return transferDues(ctx, q, s.studentId, e.yearId, leftOn);
  }

  /** What the app fills in on a TC from its records (§13 (11)). */
  async function tcAuto(
    s: CertificateStudent,
    leftOn: string,
    dues: CertificateDues | null,
  ): Promise<TcAuto> {
    const e = tcYear(s)!;
    const first = s.enrolments.at(-1)!;
    let workingDays: number | null = null;
    let daysPresent: number | null = null;
    if (ctx.registry.isEnabled('attendance')) {
      const y = await getAcademicYear(db, e.yearId);
      if (y) {
        const t = (await attendanceTotals(db, [s.studentId], y.startDate, leftOn)).get(s.studentId);
        if (t && t.days > 0) {
          workingDays = t.days;
          daysPresent = t.attended;
        }
      }
    }
    return {
      father: s.father,
      mother: s.mother,
      category: s.category
        ? (CATEGORY_LABEL[s.category as keyof typeof CATEGORY_LABEL] ?? s.category)
        : null,
      firstAdmission: { date: s.admittedOn, classLabel: first.classLabel },
      subjects: (await sectionSubjects(db, e.sectionId)).map((x) => x.name),
      workingDays,
      daysPresent,
      duesPaidUpTo: dues?.paidUpTo
        ? `${dues.paidUpTo.name} (due ${longDate(dues.paidUpTo.dueOn)})`
        : null,
      apaarId: s.apaarId,
      udisePen: s.udisePen,
    };
  }

  /** The whole content now (a TC with its records), or why it can't be made. */
  async function contentNow(
    s: CertificateStudent,
    type: CertificateType,
    year: Year,
    x: Extra,
  ): Promise<{ content: CertificateContent; dues: CertificateDues | null } | string> {
    const base = baseContent(s, type, year, x);
    if (typeof base === 'string') return base;
    if (type === 'fee') {
      if (!ctx.registry.isEnabled('fees'))
        return 'Fees aren’t kept in the app, so it can’t make a fee certificate.';
      const f = x.fee;
      if (!f) return 'Choose the period.';
      const paid = await feesPaid(ctx, db, s.studentId, f.period.from, f.period.to);
      if (!paid.totalPaise) return `No fees were received for this student in ${f.period.label}.`;
      // Not chosen yet (a preview): heads named "tuition" are taken as tuition.
      const tuition = new Set(
        f.tuitionHeadIds ?? paid.heads.filter((h) => /tuition/i.test(h.name)).map((h) => h.headId),
      );
      const heads = paid.heads.map((h) => ({ ...h, tuition: tuition.has(h.headId) }));
      return {
        content: {
          ...base,
          fee: {
            period: f.period,
            receipts: paid.receipts,
            heads,
            tuitionPaise: heads.filter((h) => h.tuition).reduce((t, h) => t + h.paise, 0),
            finesPaise: paid.finesPaise,
            chargesPaise: paid.chargesPaise,
            advancePaise: paid.advancePaise,
            convenienceFeePaise: paid.convenienceFeePaise,
            totalPaise: paid.totalPaise,
          },
        },
        dues: null,
      };
    }
    if (type !== 'tc') return { content: base, dues: null };
    const leftOn = x.leftOn ?? s.leftOn ?? todayIst();
    const dues = await duesOf(db, s, leftOn);
    return {
      content: {
        ...base,
        leftOn,
        tc: { auto: await tcAuto(s, leftOn, dues), details: x.details },
      },
      dues,
    };
  }

  async function shapeAll(rows: CertificateRow[], withContent: boolean): Promise<Certificate[]> {
    const names = await repo.names(
      db,
      rows.flatMap((r) => [
        r.requestedBy,
        r.decidedBy,
        r.cancelledBy,
        ...r.copies.map((c) => c.issuedBy),
      ]),
    );
    const students = new Map<string, CertificateStudent | null>();
    for (const id of new Set(rows.map((r) => r.studentId)))
      students.set(id, await certificateStudent(db, id));
    const out: Certificate[] = [];
    for (const r of rows) {
      const s = students.get(r.studentId) ?? null;
      let content: CertificateContent | null = null;
      let dues: CertificateDues | null = null;
      if (withContent) {
        if (r.content) content = CertificateContentSchema.parse(r.content);
        else if (s) {
          const c = await contentNow(s, r.type as CertificateType, r.academicYear, extraOf(r));
          if (typeof c !== 'string') ({ content, dues } = c);
        }
      }
      const frozen = r.content ? CertificateContentSchema.parse(r.content) : null;
      out.push({
        id: r.id,
        type: r.type as CertificateType,
        status: r.status as Certificate['status'],
        number: r.number,
        student: {
          id: r.studentId,
          name: frozen?.studentName ?? s?.name ?? '—',
          admissionNo: frozen?.admissionNo ?? s?.admissionNo ?? '—',
        },
        yearLabel: r.academicYear.label,
        purpose: r.purpose,
        conduct: r.conduct as Certificate['conduct'],
        remark: r.remark,
        leftOn: ymd(r.leftOn),
        dues: r.status === 'requested' ? dues : null,
        issuedWithDues:
          r.duesPaise && r.duesOverrideReason
            ? { paise: r.duesPaise, reason: r.duesOverrideReason }
            : null,
        copies: r.copies.map((c) => ({
          copyNo: c.copyNo,
          reason: c.reason,
          issuedBy: c.issuedBy ? (names.get(c.issuedBy) ?? null) : null,
          issuedAt: c.issuedAt.toISOString(),
        })),
        requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
        requestedAt: r.requestedAt.toISOString(),
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decidedAt: iso(r.decidedAt),
        declineReason: r.declineReason,
        cancelledBy: r.cancelledBy ? (names.get(r.cancelledBy) ?? null) : null,
        cancelledAt: iso(r.cancelledAt),
        cancelReason: r.cancelReason,
        verifyPath: r.verifyCode ? `/verify/${r.verifyCode}` : null,
        content,
        school: null,
      });
    }
    return out;
  }

  const one = async (r: CertificateRow): Promise<Certificate> => {
    const s = await getSchoolContact(db, ctx.config.SCHOOL_NAME);
    return {
      ...(await shapeAll([r], true))[0]!,
      school: {
        name: s.name,
        address: s.address,
        phone: s.phone,
        affiliationNo: s.affiliationNo,
        udiseCode: s.udiseCode,
      },
    };
  };

  async function locked(tx: Tx, id: string) {
    const c = await repo.lock(tx, id);
    if (!c) throw errors.notFound('Certificate');
    return c;
  }

  /**
   * Requested → Issued: number, verify code, what prints frozen (§13 (5), (6)). A TC first
   * checks the fees owed by the leaving date (the principal's reason when any, §13 (3), (13))
   * and marks an active student Left on that date (§13 (12)).
   */
  async function issueIn(
    tx: Tx,
    c: CertificateRow,
    by: string,
    duesReason: string | null,
    meta: AuditRequestMeta,
  ) {
    const s = await certificateStudent(tx as unknown as Db, c.studentId);
    if (!s) throw errors.notFound('Student');
    const now = await contentNow(s, c.type as CertificateType, c.academicYear, extraOf(c));
    if (typeof now === 'string') throw errors.conflict(now);
    const owed = now.dues?.owedPaise ?? 0;
    if (owed > 0 && !duesReason)
      throw new AppError(
        'CONFLICT',
        409,
        `${formatPaise(owed)} in fees is owed by the leaving date. Collect it first, or give a reason to issue the TC anyway.`,
        { reason: 'dues_owed', owedPaise: owed },
      );
    const seq = await repo.nextSeq(tx, c.type, c.academicYearId);
    const after = await repo.update(tx, c.id, {
      status: 'issued',
      seq,
      number: numberOf(c.type as CertificateType, c.academicYear.label, seq),
      verifyCode: newCode(),
      content: now.content,
      decidedBy: by,
      decidedAt: new Date(),
      ...(c.type === 'tc'
        ? { duesPaise: owed, duesOverrideReason: owed > 0 ? duesReason : null }
        : {}),
    });
    let markedLeft = false;
    if (c.type === 'tc')
      markedLeft = await markStudentLeft(
        ctx,
        tx,
        { studentId: c.studentId, leftOn: now.content.leftOn!, yearId: tcYear(s)!.yearId },
        meta,
      );
    await ctx.audit.record(tx, meta, {
      action: 'certificates.certificate.issue',
      entity: 'certificate',
      entityId: c.id,
      before: auditOf(c),
      after: {
        ...auditOf(after),
        ...(c.type === 'tc'
          ? { duesPaise: owed, duesReason: owed > 0 ? duesReason : null, markedLeft }
          : {}),
      },
    });
    return after;
  }

  return {
    async list(principal: Principal, q: ListQuery): Promise<CertificateList> {
      const rows = await repo.list(db, { status: q.status, type: q.type });
      let data = await shapeAll(rows, false);
      const text = q.q?.toLowerCase();
      if (text)
        data = data.filter(
          (c) =>
            c.student.name.toLowerCase().includes(text) ||
            c.student.admissionNo.toLowerCase().includes(text) ||
            (c.number ?? '').toLowerCase().includes(text),
        );
      return {
        data,
        counts: await repo.counts(db),
        canRequest: principal.permissions.has(P.request),
        canApprove: principal.permissions.has(P.approve),
        years: await listAcademicYears(db),
      };
    },

    async preview(
      studentId: string,
      type: CertificateType,
      q: { leftOn?: string; fy?: number; periodYearId?: string },
    ): Promise<CertificatePreview> {
      const s = await certificateStudent(db, studentId);
      if (!s) throw errors.notFound('Student');
      if (type === 'fee' && !q.fy && !q.periodYearId) throw errors.conflict('Choose the period.');
      const fee =
        type === 'fee'
          ? {
              period: await periodOf({ fy: q.fy, yearId: q.periodYearId }),
              tuitionHeadIds: null,
            }
          : null;
      const c = await contentNow(s, type, await currentYear(db), {
        ...NO_EXTRA,
        leftOn: q.leftOn ?? null,
        fee,
      });
      if (typeof c === 'string') throw errors.conflict(c);
      return c;
    },

    async get(id: string) {
      const c = await repo.find(db, id);
      if (!c) throw errors.notFound('Certificate');
      return one(c);
    },

    async create(principal: Principal, body: Create, meta: AuditRequestMeta) {
      const year = await currentYear(db);
      const s = await certificateStudent(db, body.studentId);
      if (!s) throw errors.notFound('Student');
      const tc = body.type === 'tc';
      const extra: Extra = {
        purpose: body.type === 'bonafide' ? (body.purpose ?? null) : null,
        conduct: tc || body.type === 'character' ? (body.conduct ?? null) : null,
        remark: body.type === 'bonafide' ? null : (body.remark ?? null),
        leftOn: tc ? (body.leftOn ?? null) : null,
        details: tc ? (body.tc ?? null) : null,
        fee:
          body.type === 'fee' && body.fee
            ? { period: await periodOf(body.fee), tuitionHeadIds: body.fee.tuitionHeadIds }
            : null,
      };
      // Fee certificates are checked whole (something was paid in the period).
      const check =
        body.type === 'fee'
          ? await contentNow(s, body.type, year, extra)
          : baseContent(s, body.type, year, extra);
      if (typeof check === 'string') throw errors.conflict(check);
      if (tc && (await repo.liveTc(db, s.studentId)))
        throw errors.conflict(
          'This student already has a transfer certificate waiting or issued. Cancel it first to make a new one.',
        );
      const issueNow = Boolean(body.issueNow);
      if (issueNow && !principal.permissions.has(P.approve)) throw errors.forbidden(P.approve);
      const row = await db.$transaction(async (tx) => {
        let c = await repo.create(tx, {
          academicYearId: year.id,
          studentId: s.studentId,
          type: body.type,
          purpose: extra.purpose,
          conduct: extra.conduct,
          remark: extra.remark,
          leftOn: extra.leftOn ? new Date(`${extra.leftOn}T00:00:00Z`) : null,
          details: extra.details ?? extra.fee ?? undefined,
          requestedBy: principal.userId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'certificates.certificate.request',
          entity: 'certificate',
          entityId: c.id,
          after: auditOf(c),
        });
        // The principal's own can be issued at once (§13 (8)); others wait for the principal.
        if (issueNow) c = await issueIn(tx, c, principal.userId, body.duesReason ?? null, meta);
        else {
          const approvers = (await usersHolding(tx, P.approve))
            .map((u) => u.id)
            .filter((u) => u !== principal.userId);
          await notify(tx, {
            userIds: approvers,
            type: 'certificates.certificate.requested',
            title: `${CERTIFICATE_TYPE_LABEL[body.type]} to approve`,
            body: `Requested by ${principal.name}`,
            link: '/certificates',
            data: { certificateId: c.id },
            dedupeKey: `certificates.requested:${c.id}`,
          });
        }
        return c;
      });
      return one(row);
    },

    async issue(
      principal: Principal,
      id: string,
      duesReason: string | null,
      meta: AuditRequestMeta,
    ) {
      const row = await db.$transaction(async (tx) => {
        const c = await locked(tx, id);
        if (c.status !== 'requested')
          throw errors.conflict('Only a requested certificate can be issued.');
        const after = await issueIn(tx, c, principal.userId, duesReason, meta);
        if (c.requestedBy && c.requestedBy !== principal.userId)
          await notify(tx, {
            userIds: [c.requestedBy],
            type: 'certificates.certificate.issued',
            title: `${CERTIFICATE_TYPE_LABEL[c.type as CertificateType]} ${after.number} issued`,
            body: 'Ready to print.',
            link: '/certificates',
            data: { certificateId: c.id },
            dedupeKey: `certificates.issued:${c.id}`,
          });
        return after;
      });
      return one(row);
    },

    async decline(principal: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const row = await db.$transaction(async (tx) => {
        const c = await locked(tx, id);
        if (c.status !== 'requested')
          throw errors.conflict('Only a requested certificate can be declined.');
        const after = await repo.update(tx, id, {
          status: 'declined',
          declineReason: reason,
          decidedBy: principal.userId,
          decidedAt: new Date(),
        });
        await ctx.audit.record(tx, meta, {
          action: 'certificates.certificate.decline',
          entity: 'certificate',
          entityId: id,
          before: auditOf(c),
          after: { ...auditOf(after), reason },
        });
        if (c.requestedBy && c.requestedBy !== principal.userId)
          await notify(tx, {
            userIds: [c.requestedBy],
            type: 'certificates.certificate.declined',
            title: `${CERTIFICATE_TYPE_LABEL[c.type as CertificateType]} declined`,
            body: reason,
            link: '/certificates',
            data: { certificateId: id },
            dedupeKey: `certificates.declined:${id}`,
          });
        return after;
      });
      return one(row);
    },

    async cancel(principal: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const row = await db.$transaction(async (tx) => {
        const c = await locked(tx, id);
        if (c.status !== 'issued')
          throw errors.conflict('Only an issued certificate can be cancelled.');
        const after = await repo.update(tx, id, {
          status: 'cancelled',
          cancelReason: reason,
          cancelledBy: principal.userId,
          cancelledAt: new Date(),
        });
        await ctx.audit.record(tx, meta, {
          action: 'certificates.certificate.cancel',
          entity: 'certificate',
          entityId: id,
          before: auditOf(c),
          after: { ...auditOf(after), reason },
        });
        return after;
      });
      return one(row);
    },

    /** A duplicate copy of an issued certificate, same number (§13 (14)). */
    async copy(principal: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const row = await db.$transaction(async (tx) => {
        const c = await locked(tx, id);
        if (c.status !== 'issued')
          throw errors.conflict('Only an issued certificate can have a duplicate copy.');
        const copy = await repo.addCopy(tx, id, reason, principal.userId);
        await ctx.audit.record(tx, meta, {
          action: 'certificates.certificate.copy',
          entity: 'certificate',
          entityId: id,
          after: { ...auditOf(c), copyNo: copy.copyNo, reason },
        });
        return (await repo.find(tx, id))!;
      });
      return one(row);
    },

    /** Public verify page (§13 (4)): never the date of birth, parents or class. */
    async verify(code: string): Promise<CertificateVerify> {
      const c = await repo.byCode(db, code);
      if (!c || !c.content || !c.number || !c.decidedAt) throw errors.notFound('Certificate');
      const content = CertificateContentSchema.parse(c.content);
      const school = await getSchoolContact(db, ctx.config.SCHOOL_NAME);
      return {
        school: school.name,
        type: c.type as CertificateType,
        number: c.number,
        issuedOn: todayIst(c.decidedAt),
        status: c.status === 'cancelled' ? 'cancelled' : 'valid',
        student: shortName(content.studentName),
      };
    },
  };
}
