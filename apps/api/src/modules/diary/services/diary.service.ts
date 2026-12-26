import {
  DIARY_LINE_KIND_LABEL,
  DIARY_MAX_LINES,
  DIARY_PARENT_DAYS,
  DIARY_PERMISSIONS,
  todayIst,
  type ChildDiary,
  type DiaryLine,
  type DiaryLineInputSchema,
  type DiaryLineKind,
  type DiaryOptions,
  type DiaryAcks,
  type DiaryPage,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getSectionPlacement, listYearClasses, sectionSubjects } from '../../academics/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { homeworkSetOn } from '../../homework/index.js';
import {
  isGuardianOf,
  parentsInSections,
  placements,
  sectionRoster,
} from '../../students/index.js';
import { diaryRepo, fromDbDate, type LineRow, type PageRow } from '../repo/diary.repo.js';

const P = DIARY_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const day = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));

/** What the audit log keeps about a line: never its text (it is for parents and may name people). */
const auditLine = (l: { pageId: string; kind: string; subjectId: string | null }) => ({
  pageId: l.pageId,
  kind: l.kind,
  subjectId: l.subjectId,
});

/**
 * Class diary slice 1 (diary.md §13). One page per section and school day, made of lines.
 * `diary:entry:write` scope all (office, principal) writes anywhere; own-class = a subject
 * teacher's own subject in their own sections, and any line (with or without a subject) in a
 * section they are class teacher of. Publishing: scope all, or the section's class teacher.
 * Read follows the sections the user teaches in or is class teacher of.
 */
export function diaryService(ctx: PlatformContext) {
  const db = ctx.db;

  /**
   * Where the user may act this year: `null` = every section; otherwise class-teacher sections
   * and subject-teacher (section, subject) pairs.
   */
  async function reach(who: Principal, permission: string, yearId: string) {
    const scope = scopeFor(who, permission);
    if (scope === 'all') return null;
    const none = {
      classSecs: new Set<string>(),
      pairs: new Set<string>(),
      subjectSecs: new Set<string>(),
    };
    if (scope !== 'own-class') return none;
    const [classSecs, subj] = await Promise.all([
      ctx.scopes.classSections(who.userId, yearId),
      ctx.scopes.subjectSections(who.userId, yearId),
    ]);
    return {
      classSecs: new Set(classSecs),
      pairs: new Set(subj.map((x) => `${x.sectionId}:${x.subjectId}`)),
      subjectSecs: new Set(subj.map((x) => x.sectionId)),
    };
  }
  type Reach = Awaited<ReturnType<typeof reach>>;
  const maySee = (r: Reach, sectionId: string) =>
    r === null || r.classSecs.has(sectionId) || r.subjectSecs.has(sectionId);
  /** Lines without a subject (reminders, remarks for the class) need the class teacher or office. */
  const mayWrite = (r: Reach, sectionId: string, subjectId: string | null) =>
    r === null ||
    r.classSecs.has(sectionId) ||
    (subjectId !== null && r.pairs.has(`${sectionId}:${subjectId}`));
  const mayPublish = (r: Reach, sectionId: string) => r === null || r.classSecs.has(sectionId);

  async function reaches(who: Principal, yearId: string) {
    const [read, write, publish] = await Promise.all([
      reach(who, P.read, yearId),
      reach(who, P.write, yearId),
      reach(who, P.publish, yearId),
    ]);
    return { read, write, publish };
  }
  type Reaches = Awaited<ReturnType<typeof reaches>>;
  const canSee = (r: Reaches, sectionId: string) =>
    maySee(r.read, sectionId) || maySee(r.write, sectionId) || mayPublish(r.publish, sectionId);

  async function placement(sectionId: string) {
    const p = await getSectionPlacement(db, sectionId);
    if (!p) return null;
    return { label: `${p.classLabel}-${p.sectionName}`, yearId: p.yearId };
  }

  /** The year pages can be written in today, or a 409. */
  async function writableYear() {
    const y = await academicYearOn(db, todayIst());
    if (!y) throw errors.conflict('There is no academic year for today. Set one up in Settings.');
    return y;
  }

  /** Homework set on these days (empty while the Homework module is off). */
  async function homeworkOn(sectionId: string, dates: string[]) {
    if (!ctx.registry.isEnabled('homework')) return new Map<string, never[]>();
    return homeworkSetOn(db, sectionId, dates);
  }

  const lineView = (l: LineRow, canEdit: boolean): DiaryLine => ({
    id: l.id,
    kind: l.kind as DiaryLineKind,
    subjectId: l.subjectId,
    subjectName: l.subject?.name ?? null,
    text: l.text,
    edited: l.edited,
    canEdit,
    history: l.revisions.map((r) => ({
      text: r.text,
      action: r.action as 'edited' | 'removed',
      at: r.createdAt.toISOString(),
    })),
    updatedAt: l.updatedAt.toISOString(),
  });

  async function pageView(
    sectionId: string,
    label: string,
    date: string,
    row: PageRow | null,
    r: Reaches,
    writable: boolean,
  ): Promise<DiaryPage> {
    const lines = row?.lines ?? [];
    const asks = row?.status === 'published' && row.ackRequested;
    return {
      id: row?.id ?? null,
      sectionId,
      sectionLabel: label,
      date,
      status: row ? (row.status as 'draft' | 'published') : 'empty',
      publishedAt: row?.publishedAt?.toISOString() ?? null,
      lines: lines
        .filter((l) => !l.removedAt)
        .map((l) => lineView(l, writable && mayWrite(r.write, sectionId, l.subjectId))),
      removed: lines.filter((l) => l.removedAt).map((l) => lineView(l, false)),
      homework: (await homeworkOn(sectionId, [date])).get(date) ?? [],
      canWrite:
        writable &&
        (r.write === null ||
          r.write.classSecs.has(sectionId) ||
          [...r.write.pairs].some((x) => x.startsWith(`${sectionId}:`))),
      canPublish: writable && mayPublish(r.publish, sectionId) && row?.status === 'draft',
      canAsk: writable && mayPublish(r.publish, sectionId) && !!row,
      ackRequested: row?.ackRequested ?? false,
      version: row?.version ?? 0,
      acks: asks ? await ackCounts(row) : null,
    };
  }

  /** Latest Seen per child of the section (any of their parents), in roll order. */
  async function ackRoll(row: PageRow) {
    const [roster, acks] = await Promise.all([
      sectionRoster(db, row.sectionId),
      diaryRepo.acks(db, row.id),
    ]);
    const latest = new Map<string, (typeof acks)[number]>();
    for (const a of acks) {
      const was = latest.get(a.studentId);
      if (!was || a.version > was.version || (a.version === was.version && a.seenAt > was.seenAt))
        latest.set(a.studentId, a);
    }
    return roster.map((x) => {
      const a = latest.get(x.studentId);
      return {
        studentId: x.studentId,
        name: x.name,
        rollNo: x.rollNo,
        seen: a ? { at: a.seenAt.toISOString(), current: a.version === row.version } : null,
      };
    });
  }

  async function ackCounts(row: PageRow) {
    const roll = await ackRoll(row);
    return {
      seen: roll.filter((x) => x.seen).length,
      current: roll.filter((x) => x.seen?.current).length,
      total: roll.length,
    };
  }

  /** A page the user may ask on (class teacher / office, current year), or 404 / 403 / 409. */
  async function loadForAsk(who: Principal, pageId: string) {
    const row = await diaryRepo.pageById(db, pageId);
    if (!row) throw errors.notFound('Diary page');
    const r = await reaches(who, row.academicYearId);
    if (!canSee(r, row.sectionId)) throw errors.notFound('Diary page');
    if (!mayPublish(r.publish, row.sectionId))
      throw errors.forbidden(`${P.publish} (class teacher)`);
    const year = await writableYear();
    if (row.academicYearId !== year.id)
      throw errors.conflict('Diary pages of past years can’t be changed.');
    return row;
  }

  /** Pages can be written for days of the current academic year up to today. */
  function checkDate(date: string, year: { startDate: string; endDate: string }) {
    if (date > todayIst()) throw invalid('date', 'The diary can’t be written for a day ahead');
    if (date < year.startDate || date > year.endDate)
      throw invalid('date', 'Choose a day of this academic year');
  }

  /** The page of a line the user may change (current year, not removed), or 404 / 403 / 409. */
  async function loadLine(who: Principal, id: string) {
    const l = await diaryRepo.line(db, id);
    if (!l || l.removedAt) throw errors.notFound('Diary line');
    const r = await reaches(who, l.page.academicYearId);
    if (!canSee(r, l.page.sectionId)) throw errors.notFound('Diary line');
    if (!mayWrite(r.write, l.page.sectionId, l.subjectId))
      throw errors.forbidden(`${P.write} (own subject or own class)`);
    const year = await writableYear();
    if (l.page.academicYearId !== year.id)
      throw errors.conflict('Diary pages of past years can’t be changed.');
    return l;
  }

  /** The section's parents who can use the parent app's diary. */
  async function parentsOf(sectionId: string) {
    const [inSection, holders] = await Promise.all([
      parentsInSections(db, [sectionId]),
      usersHolding(db, P.childRead, ['parent']),
    ]);
    const ok = new Set(holders.map((u) => u.id));
    return inSection.filter((id) => ok.has(id));
  }

  async function freshPage(who: Principal, pageId: string): Promise<DiaryPage> {
    const row = (await diaryRepo.pageById(db, pageId))!;
    const sectionId = row.sectionId;
    const place = (await placement(sectionId))!;
    const year = await academicYearOn(db, todayIst());
    return pageView(
      sectionId,
      place.label,
      fromDbDate(row.date),
      row,
      await reaches(who, row.academicYearId),
      year?.id === row.academicYearId,
    );
  }

  return {
    async options(who: Principal): Promise<DiaryOptions> {
      const today = todayIst();
      const year = await academicYearOn(db, today);
      if (!year) return { today, yearStart: null, sections: [] };
      const [r, classes] = await Promise.all([reaches(who, year.id), listYearClasses(db, year.id)]);
      return {
        today,
        yearStart: year.startDate,
        sections: classes.flatMap((c) =>
          c.sections
            .filter((s) => canSee(r, s.id))
            .map((s) => ({
              id: s.id,
              label: `${c.label}-${s.name}`,
              canWriteGeneral: mayWrite(r.write, s.id, null),
              canPublish: mayPublish(r.publish, s.id),
              subjects: c.subjects.map((x) => ({
                id: x.id,
                name: x.name,
                canWrite: mayWrite(r.write, s.id, x.id),
              })),
            })),
        ),
      };
    },

    async page(who: Principal, q: { sectionId: string; date: string }): Promise<DiaryPage> {
      const place = await placement(q.sectionId);
      if (!place) throw errors.notFound('Section');
      const r = await reaches(who, place.yearId);
      if (!canSee(r, q.sectionId)) throw errors.forbidden(`${P.read} (own class)`);
      const year = await academicYearOn(db, todayIst());
      const row = await diaryRepo.page(db, q.sectionId, q.date);
      return pageView(q.sectionId, place.label, q.date, row, r, year?.id === place.yearId);
    },

    async addLine(
      who: Principal,
      body: z.output<typeof DiaryLineInputSchema>,
      meta: AuditRequestMeta,
    ): Promise<DiaryPage> {
      const year = await writableYear();
      const place = await placement(body.sectionId);
      if (!place || place.yearId !== year.id)
        throw invalid('sectionId', 'Choose a section of this academic year');
      checkDate(body.date, year);
      const subjectId = body.subjectId ?? null;
      if (subjectId && !(await sectionSubjects(db, body.sectionId)).some((s) => s.id === subjectId))
        throw invalid('subjectId', 'This subject isn’t taught in that class');
      const r = await reaches(who, year.id);
      if (!mayWrite(r.write, body.sectionId, subjectId))
        throw errors.forbidden(
          subjectId ? `${P.write} (own subject or own class)` : `${P.write} (class teacher)`,
        );

      const pageId = await db.$transaction(async (tx) => {
        const page = await diaryRepo.lockPage(tx, year.id, body.sectionId, body.date, meta.actorId);
        if (page.lines.filter((l) => !l.removedAt).length >= DIARY_MAX_LINES)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Up to ${DIARY_MAX_LINES} lines a day. Remove one to add another.`,
          );
        const line = await diaryRepo.addLine(tx, {
          pageId: page.id,
          kind: body.kind,
          subjectId,
          text: body.text,
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        if (page.status === 'published') await diaryRepo.bumpVersion(tx, page.id);
        await ctx.audit.record(tx, meta, {
          action: 'diary.line.add',
          entity: 'diary_line',
          entityId: line.id,
          after: { ...auditLine(line), date: body.date, published: page.status === 'published' },
        });
        return page.id;
      });
      return freshPage(who, pageId);
    },

    /** Changes a line's text; once the page is published the old text is kept as a revision. */
    async updateLine(who: Principal, id: string, text: string, meta: AuditRequestMeta) {
      await loadLine(who, id);
      const pageId = await db.$transaction(async (tx) => {
        const l = (await diaryRepo.line(tx, id))!;
        const page = (await diaryRepo.lockPageById(tx, l.pageId))!;
        const line = page.lines.find((x) => x.id === id);
        if (!line || line.removedAt) throw errors.notFound('Diary line');
        if (line.text === text) return page.id;
        const published = page.status === 'published';
        if (published)
          await diaryRepo.addRevision(tx, {
            lineId: id,
            text: line.text,
            action: 'edited',
            changedBy: meta.actorId,
          });
        await diaryRepo.updateLine(tx, id, {
          text,
          updatedBy: meta.actorId,
          ...(published ? { edited: true } : {}),
        });
        if (published) await diaryRepo.bumpVersion(tx, page.id);
        await ctx.audit.record(tx, meta, {
          action: 'diary.line.update',
          entity: 'diary_line',
          entityId: id,
          after: { ...auditLine(line), published },
        });
        return page.id;
      });
      return freshPage(who, pageId);
    },

    /** Removes a line: deleted on a draft page; on a published page kept with its history. */
    async removeLine(who: Principal, id: string, meta: AuditRequestMeta) {
      await loadLine(who, id);
      const pageId = await db.$transaction(async (tx) => {
        const l = (await diaryRepo.line(tx, id))!;
        const page = (await diaryRepo.lockPageById(tx, l.pageId))!;
        const line = page.lines.find((x) => x.id === id);
        if (!line || line.removedAt) throw errors.notFound('Diary line');
        const published = page.status === 'published';
        if (published) {
          await diaryRepo.addRevision(tx, {
            lineId: id,
            text: line.text,
            action: 'removed',
            changedBy: meta.actorId,
          });
          await diaryRepo.updateLine(tx, id, { removedAt: new Date(), removedBy: meta.actorId });
          await diaryRepo.bumpVersion(tx, page.id);
        } else await diaryRepo.deleteLine(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'diary.line.remove',
          entity: 'diary_line',
          entityId: id,
          before: { ...auditLine(line), published },
        });
        return page.id;
      });
      return freshPage(who, pageId);
    },

    /** Publishes a draft page: parents of the section see it and are told once. */
    async publish(who: Principal, pageId: string, meta: AuditRequestMeta): Promise<DiaryPage> {
      const row = await diaryRepo.pageById(db, pageId);
      if (!row) throw errors.notFound('Diary page');
      const r = await reaches(who, row.academicYearId);
      if (!canSee(r, row.sectionId)) throw errors.notFound('Diary page');
      if (!mayPublish(r.publish, row.sectionId))
        throw errors.forbidden(`${P.publish} (class teacher)`);
      const year = await writableYear();
      if (row.academicYearId !== year.id)
        throw errors.conflict('Diary pages of past years can’t be changed.');
      const place = (await placement(row.sectionId))!;
      const parents = await parentsOf(row.sectionId);

      await db.$transaction(async (tx) => {
        const page = (await diaryRepo.lockPageById(tx, pageId))!;
        if (page.status === 'published') throw errors.conflict('This page is already published.');
        const lines = page.lines.filter((l) => !l.removedAt);
        if (!lines.length) throw errors.conflict('Write at least one line before publishing.');
        await diaryRepo.updatePage(tx, pageId, {
          status: 'published',
          publishedAt: new Date(),
          publishedBy: meta.actorId,
          version: 1,
        });
        const date = fromDbDate(page.date);
        const subjects = [...new Set(lines.flatMap((l) => (l.subject ? [l.subject.name] : [])))];
        const other = lines.filter((l) => !l.subject).map((l) => l.kind as DiaryLineKind);
        const told = await notify(tx, {
          userIds: parents,
          type: 'diary.page.published',
          title: words('Class diary for {section}: {date}', {
            section: place.label,
            date: day(date),
          }),
          body: [
            ...subjects,
            ...[...new Set(other)].map((k) => DIARY_LINE_KIND_LABEL[k].toLowerCase()),
          ]
            .join(', ')
            .concat(page.ackRequested ? '. Please tap Seen once you’ve read it.' : ''),
          link: familyLink('diary.child'),
          data: { pageId },
          dedupeKey: `diary.publish:${pageId}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'diary.page.publish',
          entity: 'diary_page',
          entityId: pageId,
          after: {
            sectionId: page.sectionId,
            date,
            lines: lines.length,
            ackRequested: page.ackRequested,
            notified: told,
          },
        });
      });
      return freshPage(who, pageId);
    },

    /**
     * Asks parents to confirm they've seen a page, or stops asking (slice 2). Asking on a page
     * already published tells its parents once; on a draft the publish notice says so.
     */
    async ask(who: Principal, pageId: string, ask: boolean, meta: AuditRequestMeta) {
      const row = await loadForAsk(who, pageId);
      if (row.ackRequested === ask) return freshPage(who, pageId);
      const place = (await placement(row.sectionId))!;
      const parents = ask && row.status === 'published' ? await parentsOf(row.sectionId) : [];
      await db.$transaction(async (tx) => {
        const page = (await diaryRepo.lockPageById(tx, pageId))!;
        if (page.ackRequested === ask) return;
        await diaryRepo.updatePage(tx, pageId, { ackRequested: ask });
        const date = fromDbDate(page.date);
        const told =
          ask && page.status === 'published'
            ? await notify(tx, {
                userIds: parents,
                type: 'diary.page.ack_requested',
                title: words('Please confirm you’ve seen the class diary for {section}: {date}', {
                  section: place.label,
                  date: day(date),
                }),
                body: words('Open it on the Class diary card and tap Seen.'),
                link: familyLink('diary.child'),
                data: { pageId },
                dedupeKey: `diary.ack:${pageId}`,
              })
            : 0;
        await ctx.audit.record(tx, meta, {
          action: ask ? 'diary.page.ack_request' : 'diary.page.ack_stop',
          entity: 'diary_page',
          entityId: pageId,
          after: { sectionId: page.sectionId, date, notified: told },
        });
      });
      return freshPage(who, pageId);
    },

    /** Who in the section has confirmed the page, in roll order (staff who can see it). */
    async acks(who: Principal, pageId: string): Promise<DiaryAcks> {
      const row = await diaryRepo.pageById(db, pageId);
      if (!row) throw errors.notFound('Diary page');
      const r = await reaches(who, row.academicYearId);
      if (!canSee(r, row.sectionId)) throw errors.notFound('Diary page');
      return { version: row.version, data: await ackRoll(row) };
    },

    /**
     * A parent taps Seen for their child (slice 2): only a published page of the child's current
     * section that asks for it. Seen again after a change moves it to the latest version.
     */
    async seen(who: Principal, studentId: string, pageId: string, meta: AuditRequestMeta) {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const sectionId = (await placements(db, [studentId])).get(studentId)?.sectionId;
      const row = await diaryRepo.pageById(db, pageId);
      if (!row || row.status !== 'published' || row.sectionId !== sectionId)
        throw errors.notFound('Diary page');
      if (!row.ackRequested) throw errors.conflict('This page doesn’t ask parents to confirm.');
      const ack = await db.$transaction(async (tx) => {
        const page = (await diaryRepo.lockPageById(tx, pageId))!;
        const a = await diaryRepo.upsertAck(tx, pageId, studentId, who.userId, page.version);
        await ctx.audit.record(tx, meta, {
          action: 'diary.page.seen',
          entity: 'diary_page',
          entityId: pageId,
          after: { studentId, version: page.version, channel: 'app' },
        });
        return a;
      });
      return { at: ack.seenAt.toISOString(), current: true };
    },

    /** A parent's child: published pages of their current section from the last week. */
    async child(who: Principal, studentId: string): Promise<ChildDiary> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      const sectionId = (await placements(db, [studentId])).get(studentId)?.sectionId;
      const from = addDays(today, -(DIARY_PARENT_DAYS - 1));
      const notes = (await diaryRepo.childNotes(db, studentId, from)).map((n) => ({
        id: n.id,
        date: fromDbDate(n.date),
        subjectName: n.subject?.name ?? null,
        text: n.text,
      }));
      if (!sectionId) return { today, notes, data: [] };
      const rows = await diaryRepo.published(db, sectionId, from);
      const [hw, acks] = await Promise.all([
        homeworkOn(
          sectionId,
          rows.map((r) => fromDbDate(r.date)),
        ),
        diaryRepo.childAcks(
          db,
          rows.map((r) => r.id),
          studentId,
          who.userId,
        ),
      ]);
      const ackOf = new Map(acks.map((a) => [a.pageId, a]));
      return {
        today,
        notes,
        data: rows.map((p) => {
          const date = fromDbDate(p.date);
          return {
            id: p.id,
            date,
            lines: p.lines
              .filter((l) => !l.removedAt)
              .map((l) => ({
                id: l.id,
                kind: l.kind as DiaryLineKind,
                subjectName: l.subject?.name ?? null,
                text: l.text,
                edited: l.edited,
              })),
            homework: hw.get(date) ?? [],
            ackRequested: p.ackRequested,
            seen: (() => {
              const a = ackOf.get(p.id);
              return a ? { at: a.seenAt.toISOString(), current: a.version === p.version } : null;
            })(),
          };
        }),
      };
    },
  };
}
