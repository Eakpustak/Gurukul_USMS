import {
  PrivacyPurposeSchema,
  todayIst,
  type ChildConsentInput,
  type ChildConsents,
  type ConsentRegister,
  type ConsentState,
  type PaperConsentInput,
  type PrivacyNotice,
  type PrivacyNoticeInput,
  type PrivacyPurpose,
  type StudentConsents,
} from '@usms/shared';
import { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import {
  guardianOfUser,
  isGuardianOf,
  sectionRoster,
  studentWithGuardians,
} from '../../students/index.js';
import { privacyRepo as repo } from '../repo/privacy.repo.js';

type NoticeRow = NonNullable<Awaited<ReturnType<typeof repo.currentNotice>>>;
type ConsentRow = Awaited<ReturnType<typeof repo.consents>>[number];

const purposesOf = (n: NoticeRow): PrivacyPurpose[] =>
  z.array(PrivacyPurposeSchema).parse(n.purposes);
const day = (d: Date) => d.toISOString().slice(0, 10);

const notice = (n: NoticeRow, names: Map<string, string>): PrivacyNotice => ({
  id: n.id,
  version: n.version,
  body: n.body,
  purposes: purposesOf(n),
  publishedAt: n.publishedAt.toISOString(),
  publishedByName: n.publishedBy ? (names.get(n.publishedBy) ?? null) : null,
});

/** The newest answer decides; a no after a yes is a withdrawal. `rows` oldest first. */
function stateOf(
  rows: ConsentRow[],
  key: string,
): { state: ConsentState; last: ConsentRow | null } {
  const mine = rows.filter((r) => r.purposeKey === key);
  const last = mine.at(-1) ?? null;
  if (!last) return { state: 'none', last };
  if (last.given) return { state: 'given', last };
  return { state: mine.some((r) => r.given) ? 'withdrawn' : 'refused', last };
}

/** Privacy notice and consents (privacy.md §13). Nothing here is ever changed, only added to. */
export function consentsService(ctx: PlatformContext) {
  const db = ctx.db;

  function childView(
    s: { studentId: string; firstName: string },
    n: NoticeRow | null,
    names: Map<string, string>,
    rows: ConsentRow[],
  ): ChildConsents {
    const lines = (n ? purposesOf(n) : []).map((p) => {
      const { state, last } = stateOf(rows, p.key);
      return {
        ...p,
        state,
        current: last?.noticeId === n!.id,
        by: last?.guardianName ?? null,
        at: last?.at.toISOString() ?? null,
      };
    });
    return {
      studentId: s.studentId,
      firstName: s.firstName,
      notice: n ? notice(n, names) : null,
      lines,
      needsAnswer: lines.some((l) => !l.current),
    };
  }

  /** Adds the answers that say something new, or that answer a newer notice. */
  async function save(
    student: { studentId: string },
    guardian: { id: string; name: string; relation: string },
    input: ChildConsentInput,
    how: { channel: 'app' | 'paper'; signedOn: string | null },
    meta: AuditRequestMeta,
  ) {
    await db.$transaction(async (tx) => {
      await repo.lock(tx);
      const n = await repo.currentNotice(tx);
      if (!n) throw errors.conflict('The school hasn’t published a privacy notice yet.');
      if (n.id !== input.noticeId)
        throw new AppError(
          'CONFLICT',
          409,
          'The privacy notice has changed. Read the new one, then answer.',
          { reason: 'new-notice' },
        );
      const titles = new Map(purposesOf(n).map((p) => [p.key, p.title]));
      if (input.answers.some((a) => !titles.has(a.key)))
        throw errors.conflict('One of those purposes isn’t in the notice.');
      const rows = await repo.consents(tx, [student.studentId]);
      const fresh = input.answers.filter((a) => {
        const { last } = stateOf(rows, a.key);
        return !last || last.given !== a.given || last.noticeId !== n.id;
      });
      if (!fresh.length) return;
      await repo.addConsents(
        tx,
        fresh.map((a) => ({
          studentId: student.studentId,
          noticeId: n.id,
          purposeKey: a.key,
          purposeTitle: titles.get(a.key)!,
          given: a.given,
          channel: how.channel,
          guardianId: guardian.id,
          guardianName: guardian.name,
          relation: guardian.relation,
          signedOn: how.signedOn ? new Date(`${how.signedOn}T00:00:00Z`) : null,
          recordedBy: meta.actorId,
        })),
      );
      await ctx.audit.record(tx, meta, {
        action: 'privacy.consent.record',
        entity: 'student',
        entityId: student.studentId,
        after: {
          channel: how.channel,
          noticeVersion: n.version,
          answers: fresh.map((a) => ({ purpose: titles.get(a.key), given: a.given })),
        },
      });
    });
    ctx.sse.broadcast('privacy.changed', {});
  }

  const studentOr404 = async (id: string) => {
    const s = await studentWithGuardians(db, id);
    if (!s) throw errors.notFound('Student');
    return s;
  };

  const self = {
    async notices() {
      const rows = await repo.notices(db);
      const names = await repo.names(
        db,
        rows.map((r) => r.publishedBy),
      );
      const [current, ...earlier] = rows.map((r) => notice(r, names));
      return { current: current ?? null, earlier };
    },

    async publish(body: PrivacyNoticeInput, meta: AuditRequestMeta) {
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const before = await repo.currentNotice(tx);
        const same =
          before &&
          before.body === body.body &&
          JSON.stringify(purposesOf(before)) === JSON.stringify(body.purposes);
        if (same) throw errors.conflict('Nothing has changed since the last version.');
        const row = await repo.createNotice(tx, {
          version: (before?.version ?? 0) + 1,
          body: body.body,
          purposes: body.purposes,
          publishedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'privacy.notice.publish',
          entity: 'prv_notice',
          entityId: row.id,
          after: { version: row.version, purposes: body.purposes.map((p) => p.title) },
        });
      });
      ctx.sse.broadcast('privacy.changed', {});
      return self.notices();
    },

    async register(sectionId: string | undefined): Promise<ConsentRegister> {
      const year = await resolveAcademicYear(db);
      const sections = year
        ? (await listYearClasses(db, year.id)).flatMap((c) =>
            c.sections.map((s) => ({ id: s.id, label: `${c.label} ${s.name}` })),
          )
        : [];
      const chosen = sections.find((s) => s.id === sectionId) ?? sections[0] ?? null;
      if (sectionId && chosen?.id !== sectionId) throw errors.notFound('Section');
      const n = await repo.currentNotice(db);
      const purposes = n ? purposesOf(n) : [];
      const roster = chosen ? await sectionRoster(db, chosen.id) : [];
      const rows = await repo.consents(
        db,
        roster.map((s) => s.studentId),
      );
      const by = new Map<string, ConsentRow[]>();
      for (const r of rows) by.set(r.studentId, [...(by.get(r.studentId) ?? []), r]);
      return {
        notice: n ? { id: n.id, version: n.version } : null,
        purposes: purposes.map((p) => ({ key: p.key, title: p.title })),
        sections,
        sectionId: chosen?.id ?? null,
        students: roster.map((s) => {
          const mine = by.get(s.studentId) ?? [];
          const found = purposes.map((p) => stateOf(mine, p.key));
          return {
            ...s,
            states: found.map((f) => f.state),
            needsAnswer: found.some((f) => f.last?.noticeId !== n?.id),
          };
        }),
      };
    },

    async student(studentId: string, canRecord: boolean): Promise<StudentConsents> {
      const s = await studentOr404(studentId);
      const [n, rows] = await Promise.all([repo.currentNotice(db), repo.consents(db, [studentId])]);
      const names = await repo.names(db, [
        n?.publishedBy ?? null,
        ...rows.filter((r) => r.channel === 'paper').map((r) => r.recordedBy),
      ]);
      return {
        ...childView(s, n, names, rows),
        guardians: s.guardians.map((g) => ({
          id: g.guardianId,
          name: g.name,
          relation: g.relation,
        })),
        history: rows.toReversed().map((r) => ({
          id: r.id,
          purpose: r.purposeTitle,
          given: r.given,
          noticeVersion: r.notice.version,
          channel: r.channel as 'app' | 'paper',
          guardianName: r.guardianName,
          relation: r.relation,
          signedOn: r.signedOn ? day(r.signedOn) : null,
          recordedByName:
            r.channel === 'paper' && r.recordedBy ? (names.get(r.recordedBy) ?? null) : null,
          at: r.at.toISOString(),
        })),
        canRecord: canRecord && s.status === 'active' && s.guardians.length > 0 && n !== null,
      };
    },

    /** The office enters a signed paper form. */
    async paper(studentId: string, body: PaperConsentInput, meta: AuditRequestMeta) {
      const s = await studentOr404(studentId);
      if (s.status !== 'active') throw errors.conflict('This student has left the school.');
      const g = s.guardians.find((x) => x.guardianId === body.guardianId);
      if (!g) throw errors.notFound('Guardian');
      if (body.signedOn > todayIst())
        throw new AppError('VALIDATION_ERROR', 400, 'Check the date on the form.', {
          errors: [{ path: 'signedOn', message: 'This date hasn’t come yet' }],
        });
      await save(
        s,
        { id: g.guardianId, name: g.name, relation: g.relation },
        body,
        { channel: 'paper', signedOn: body.signedOn },
        meta,
      );
      return self.student(studentId, true);
    },

    async child(who: Principal, studentId: string): Promise<ChildConsents> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const s = await studentOr404(studentId);
      const [n, rows] = await Promise.all([repo.currentNotice(db), repo.consents(db, [studentId])]);
      return childView(s, n, new Map(), rows);
    },

    async answer(
      who: Principal,
      studentId: string,
      body: ChildConsentInput,
      meta: AuditRequestMeta,
    ): Promise<ChildConsents> {
      const g = await guardianOfUser(db, who.userId, studentId);
      if (!g) throw errors.notFound('Student');
      await save({ studentId }, g, body, { channel: 'app', signedOn: null }, meta);
      return self.child(who, studentId);
    },
  };
  return self;
}
