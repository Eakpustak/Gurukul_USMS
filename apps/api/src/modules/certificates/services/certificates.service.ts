import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import {
  CERTIFICATES_PERMISSIONS as P,
  CERTIFICATE_PREFIX,
  CERTIFICATE_TYPE_LABEL,
  CertificateContentSchema,
  shortName,
  todayIst,
  type Certificate,
  type CertificateContent,
  type CertificateCreateSchema,
  type CertificateList,
  type CertificateListQuerySchema,
  type CertificateType,
  type CertificateVerify,
} from '@usms/shared';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { getSchoolContact, resolveAcademicYear } from '../../core-settings/index.js';
import { certificateStudent, type CertificateStudent } from '../../students/index.js';
import { certificatesRepo as repo, type CertificateRow } from '../repo/certificates.repo.js';

type Create = z.output<typeof CertificateCreateSchema>;
type ListQuery = z.output<typeof CertificateListQuerySchema>;

/** What the audit log keeps: never the student's name or details. */
const auditOf = (c: CertificateRow) => ({
  type: c.type,
  status: c.status,
  number: c.number,
  studentId: c.studentId,
  academicYearId: c.academicYearId,
});

/** `BC/2026-27/0001` (certificates.md §13 (5)). */
const numberOf = (type: CertificateType, yearLabel: string, seq: number) =>
  `${CERTIFICATE_PREFIX[type]}/${yearLabel}/${String(seq).padStart(4, '0')}`;

/** Random, unguessable code for the QR (§13 (9)). */
const newCode = () => randomBytes(16).toString('base64url');

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * What a certificate would print now, or the reason it can't be made (§13 (7)).
 * Bonafide: enrolled and active this year. Character: any enrolment, current or left.
 */
function contentFor(
  s: CertificateStudent,
  type: CertificateType,
  year: { id: string; label: string },
  extra: { purpose: string | null; conduct: string | null; remark: string | null },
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
    const e = s.enrolments.find((x) => x.yearId === year.id);
    if (s.status !== 'active' || !e || e.status !== 'active')
      return `A bonafide certificate is only for a student studying here in ${year.label}.`;
    classLabel = `${e.classLabel} ${e.sectionName}`;
  } else {
    const last = s.enrolments[0];
    if (!last) return 'This student has never been placed in a class.';
    classLabel = last.classLabel;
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
    leftOn: type === 'character' ? s.leftOn : null,
    purpose: extra.purpose,
    conduct: extra.conduct,
    remark: extra.remark,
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

  async function shapeAll(rows: CertificateRow[], withContent: boolean): Promise<Certificate[]> {
    const names = await repo.names(
      db,
      rows.flatMap((r) => [r.requestedBy, r.decidedBy, r.cancelledBy]),
    );
    const students = new Map<string, CertificateStudent | null>();
    for (const id of new Set(rows.map((r) => r.studentId)))
      students.set(id, await certificateStudent(db, id));
    return rows.map((r) => {
      const s = students.get(r.studentId) ?? null;
      let content: CertificateContent | null = null;
      if (withContent) {
        if (r.content) content = CertificateContentSchema.parse(r.content);
        else if (s) {
          const c = contentFor(s, r.type as CertificateType, r.academicYear, r);
          content = typeof c === 'string' ? null : c;
        }
      }
      const frozen = r.content ? CertificateContentSchema.parse(r.content) : null;
      return {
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
      };
    });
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

  /** Requested → Issued: number, verify code, what prints frozen (§13 (5), (6)). */
  async function issueIn(tx: Tx, c: CertificateRow, by: string, meta: AuditRequestMeta) {
    const s = await certificateStudent(tx as unknown as Db, c.studentId);
    if (!s) throw errors.notFound('Student');
    const content = contentFor(s, c.type as CertificateType, c.academicYear, c);
    if (typeof content === 'string') throw errors.conflict(content);
    const seq = await repo.nextSeq(tx, c.type, c.academicYearId);
    const after = await repo.update(tx, c.id, {
      status: 'issued',
      seq,
      number: numberOf(c.type as CertificateType, c.academicYear.label, seq),
      verifyCode: newCode(),
      content,
      decidedBy: by,
      decidedAt: new Date(),
    });
    await ctx.audit.record(tx, meta, {
      action: 'certificates.certificate.issue',
      entity: 'certificate',
      entityId: c.id,
      before: auditOf(c),
      after: auditOf(after),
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
      };
    },

    async preview(studentId: string, type: CertificateType): Promise<CertificateContent> {
      const s = await certificateStudent(db, studentId);
      if (!s) throw errors.notFound('Student');
      const c = contentFor(s, type, await currentYear(db), {
        purpose: null,
        conduct: null,
        remark: null,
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
      const extra = {
        purpose: body.type === 'bonafide' ? (body.purpose ?? null) : null,
        conduct: body.type === 'character' ? (body.conduct ?? null) : null,
        remark: body.type === 'character' ? (body.remark ?? null) : null,
      };
      const check = contentFor(s, body.type, year, extra);
      if (typeof check === 'string') throw errors.conflict(check);
      const issueNow = Boolean(body.issueNow);
      if (issueNow && !principal.permissions.has(P.approve)) throw errors.forbidden(P.approve);
      const row = await db.$transaction(async (tx) => {
        let c = await repo.create(tx, {
          academicYearId: year.id,
          studentId: s.studentId,
          type: body.type,
          ...extra,
          requestedBy: principal.userId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'certificates.certificate.request',
          entity: 'certificate',
          entityId: c.id,
          after: auditOf(c),
        });
        // The principal's own can be issued at once (§13 (8)); others wait for the principal.
        if (issueNow) c = await issueIn(tx, c, principal.userId, meta);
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

    async issue(principal: Principal, id: string, meta: AuditRequestMeta) {
      const row = await db.$transaction(async (tx) => {
        const c = await locked(tx, id);
        if (c.status !== 'requested')
          throw errors.conflict('Only a requested certificate can be issued.');
        const after = await issueIn(tx, c, principal.userId, meta);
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
