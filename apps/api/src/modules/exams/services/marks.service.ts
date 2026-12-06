import {
  EXAMS_PERMISSIONS,
  paperFromParts,
  todayIst,
  type ExamSettings,
  type MarkCell,
  type MarkCode,
  type MarkSheet,
  type MarkSheetList,
  type MarkSheetPutSchema,
  type MarkSheetSummary,
  type PaperPart,
  type SheetAction,
  type SheetActionSchema,
  type SheetStatus,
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
import { tenant } from '../../../platform/tenant.js';
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { notify } from '../../core-notifications/index.js';
import { rosterCounts, sectionRoster, studentsInYear } from '../../students/index.js';
import { examsRepo, fromDbDate, type MarkRow } from '../repo/exams.repo.js';
import { resultsRepo } from '../repo/results.repo.js';
import { examsService } from './exams.service.js';

type PutBody = z.output<typeof MarkSheetPutSchema>;
type ActionBody = z.output<typeof SheetActionSchema>;

/** The status each action starts from and goes to (exams.md §13 (3)). */
const FLOW: Record<SheetAction, { from: SheetStatus[]; to: SheetStatus }> = {
  submit: { from: ['draft'], to: 'submitted' },
  check: { from: ['submitted'], to: 'checked' },
  return: { from: ['submitted', 'checked'], to: 'draft' },
  lock: { from: ['checked'], to: 'locked' },
  unlock: { from: ['locked'], to: 'draft' },
};
const VERB: Record<SheetAction, string> = {
  submit: 'submitted',
  check: 'checked',
  return: 'sent back',
  lock: 'locked',
  unlock: 'unlocked',
};
const NOT_DRAFT: Record<Exclude<SheetStatus, 'draft'>, string> = {
  submitted: 'These marks are submitted. Ask the class teacher to send them back to change them.',
  checked: 'These marks are checked. Ask the principal to send them back to change them.',
  locked: 'These marks are locked. Only the principal can unlock them.',
};

const P = EXAMS_PERMISSIONS;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const cell = (m: Pick<MarkRow, 'marks' | 'code'> | undefined) => ({
  marks: m?.marks == null ? null : Number(m.marks),
  code: (m?.code ?? null) as MarkCode | null,
});

/**
 * Marks entry (exams slice 2, rules in exams.md §13): one mark sheet = one paper × one section of
 * its class. A student gets marks (0 … max, halves when the school allows) or a code AB / ML / EX.
 * Who may enter: `exams:marks:enter` with scope all, or own-class = subject teacher of that
 * subject in that section, or class teacher of the section. Slice 3: a sheet goes draft →
 * submitted → checked (class teacher, `exams:marks:check`) → locked (principal,
 * `exams:marks:lock`); only draft sheets take marks; send back / unlock need a reason.
 */
export function marksService(ctx: PlatformContext) {
  const exams = examsService(ctx);

  async function halfMarks() {
    return (await examsRepo.settings(ctx.db))?.halfMarks ?? false;
  }

  /** May this user enter marks of `subjectId` in `sectionId`? Null = every sheet. */
  async function allowedFor(who: Principal, yearId: string) {
    const scope = scopeFor(who, P.marksEnter);
    if (scope === 'all') return null;
    if (scope !== 'own-class') return () => false;
    const [classSecs, subj] = await Promise.all([
      ctx.scopes.classSections(who.userId, yearId),
      ctx.scopes.subjectSections(who.userId, yearId),
    ]);
    const cls = new Set(classSecs);
    const pairs = new Set(subj.map((x) => `${x.sectionId}:${x.subjectId}`));
    return (sectionId: string, subjectId: string) =>
      cls.has(sectionId) || pairs.has(`${sectionId}:${subjectId}`);
  }

  /** Which flow actions the caller may take on a sheet in `status`, ignoring dates. */
  async function mayDo(who: Principal, yearId: string, sectionId: string, status: SheetStatus) {
    const check = scopeFor(who, P.marksCheck);
    const canCheck =
      check === 'all' ||
      (check === 'own-class' &&
        (await ctx.scopes.classSections(who.userId, yearId)).includes(sectionId));
    const canLock = scopeFor(who, P.marksLock) !== null;
    const out: SheetAction[] = [];
    if (status === 'draft') out.push('submit');
    if (status === 'submitted' && (canCheck || canLock)) out.push('check', 'return');
    if (status === 'checked' && canLock) out.push('lock', 'return');
    if (status === 'locked' && canLock) out.push('unlock');
    return out;
  }

  /** The paper, its exam and the section, checked to belong together and to the caller. */
  async function sheetOf(who: Principal, paperId: string, sectionId: string) {
    const paper = await examsRepo.findPaper(ctx.db, paperId);
    const place = paper ? await getSectionPlacement(ctx.db, sectionId) : null;
    if (!paper || !place || place.classId !== paper.classId) throw errors.notFound('Mark sheet');
    const exam = await examsRepo.find(ctx.db, paper.examId);
    if (!exam) throw errors.notFound('Mark sheet');
    const allowed = await allowedFor(who, exam.academicYearId);
    if (allowed && !allowed(sectionId, paper.subjectId)) throw errors.forbidden(P.marksEnter);
    return { paper, place, exam };
  }

  async function build(who: Principal, paperId: string, sectionId: string): Promise<MarkSheet> {
    const { paper, place, exam } = await sheetOf(who, paperId, sectionId);
    const roster = await sectionRoster(ctx.db, sectionId);
    const marks = await examsRepo.marks(
      ctx.db,
      paperId,
      sectionId,
      roster.map((r) => r.studentId),
    );
    const byStudent = new Map(marks.map((m) => [m.studentId, m]));
    const parts = paper.parts as PaperPart[];
    const partsBy = new Map<string, MarkCell[]>();
    if (parts.length)
      for (const m of await examsRepo.partMarks(
        ctx.db,
        paperId,
        roster.map((r) => r.studentId),
      )) {
        if (!partsBy.has(m.studentId))
          partsBy.set(
            m.studentId,
            parts.map(() => cell(undefined)),
          );
        partsBy.get(m.studentId)![m.part] = cell(m);
      }
    const partsOf = (sid: string) =>
      parts.length ? (partsBy.get(sid) ?? parts.map(() => cell(undefined))) : null;
    const onRoster = new Set(roster.map((r) => r.studentId));
    const leftIds = marks.filter((m) => !onRoster.has(m.studentId)).map((m) => m.studentId);
    const left = await studentsInYear(ctx.db, leftIds, exam.academicYearId);
    const date = fromDbDate(paper.date);
    const flow = await examsRepo.sheet(ctx.db, paperId, sectionId);
    const status = (flow?.status ?? 'draft') as SheetStatus;
    const open = todayIst() >= date;
    const actions = (await mayDo(who, exam.academicYearId, sectionId, status)).filter(
      (a) => a !== 'submit' || open,
    );
    const names = await examsRepo.names(ctx.db, [
      flow?.submittedBy ?? null,
      flow?.checkedBy ?? null,
      flow?.lockedBy ?? null,
    ]);
    const stamp = (by: string | null | undefined, at: Date | null | undefined) =>
      by && at ? { by: names.get(by) ?? 'Someone', at: at.toISOString() } : null;
    const rows: MarkSheet['rows'] = [
      ...roster.map((r) => ({
        studentId: r.studentId,
        name: r.name,
        admissionNo: r.admissionNo,
        rollNo: r.rollNo,
        inSection: true,
        ...cell(byStudent.get(r.studentId)),
        parts: partsOf(r.studentId),
      })),
      ...leftIds
        .map((id) => left.get(id))
        .filter((s) => s !== undefined)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({
          studentId: s.studentId,
          name: s.name,
          admissionNo: s.admissionNo,
          rollNo: null,
          inSection: false,
          ...cell(byStudent.get(s.studentId)),
          parts: parts.length ? parts.map(() => cell(undefined)) : null,
        })),
    ];
    return {
      exam: await exams.summary(exam.id),
      sheet: {
        paperId,
        subject: paper.subject,
        classId: place.classId,
        classLabel: place.classLabel,
        sectionId,
        sectionName: place.sectionName,
        date,
        maxMarks: paper.maxMarks,
        students: roster.length,
        entered: roster.filter((r) => byStudent.has(r.studentId)).length,
        status,
      },
      passMarks: paper.passMarks,
      parts: parts.map((x) => ({ name: x.name, maxMarks: x.maxMarks })),
      halfMarks: await halfMarks(),
      open,
      canEdit: open && status === 'draft',
      actions,
      // A stamp from an earlier round shows only while the sheet is at or past that step.
      submitted: status === 'draft' ? null : stamp(flow?.submittedBy, flow?.submittedAt),
      checked:
        status === 'checked' || status === 'locked'
          ? stamp(flow?.checkedBy, flow?.checkedAt)
          : null,
      locked: status === 'locked' ? stamp(flow?.lockedBy, flow?.lockedAt) : null,
      note: flow?.note ?? null,
      rows,
    };
  }

  return {
    /** Mark sheets of an exam the caller may enter. */
    async list(who: Principal, examId: string): Promise<MarkSheetList> {
      const detail = await exams.get(who, examId);
      const allowed = await allowedFor(who, detail.year.id);
      const classes = await listYearClasses(ctx.db, detail.year.id);
      const sheets: Array<
        Omit<MarkSheetSummary, 'students' | 'entered' | 'status'> & { order: number }
      > = [];
      classes.forEach((c, order) => {
        const papers = detail.classes.find((x) => x.id === c.id)?.papers ?? [];
        for (const s of c.sections)
          for (const p of papers) {
            if (allowed && !allowed(s.id, p.subjectId)) continue;
            const subject = c.subjects.find((x) => x.id === p.subjectId)!;
            sheets.push({
              order,
              paperId: p.id,
              subject: { id: subject.id, code: subject.code, name: subject.name },
              classId: c.id,
              classLabel: c.label,
              sectionId: s.id,
              sectionName: s.name,
              date: p.date,
              maxMarks: p.maxMarks,
            });
          }
      });
      const paperIds = [...new Set(sheets.map((s) => s.paperId))];
      const [roster, entered, statuses] = await Promise.all([
        rosterCounts(ctx.db, [...new Set(sheets.map((s) => s.sectionId))]),
        examsRepo.enteredCounts(ctx.db, paperIds),
        examsRepo.sheetStatuses(ctx.db, paperIds),
      ]);
      return {
        exam: detail.exam,
        data: sheets
          .sort(
            (a, b) =>
              a.order - b.order ||
              a.sectionName.localeCompare(b.sectionName) ||
              a.date.localeCompare(b.date) ||
              a.subject.code.localeCompare(b.subject.code),
          )
          .map(({ order: _o, ...s }) => ({
            ...s,
            students: roster.get(s.sectionId) ?? 0,
            entered: entered.get(`${s.paperId}:${s.sectionId}`) ?? 0,
            status: (statuses.get(`${s.paperId}:${s.sectionId}`) ?? 'draft') as SheetStatus,
          })),
      };
    },

    get: build,

    /** Save changed rows of a sheet; marks and code both null clears a mark. */
    async put(
      who: Principal,
      paperId: string,
      sectionId: string,
      body: PutBody,
      meta: AuditRequestMeta,
    ): Promise<MarkSheet> {
      const { paper, place, exam } = await sheetOf(who, paperId, sectionId);
      const date = fromDbDate(paper.date);
      if (todayIst() < date)
        throw errors.conflict(`Marks open on ${showDay(date)}, the day of the paper.`);
      const half = await halfMarks();
      const parts = paper.parts as PaperPart[];
      const roster = new Set((await sectionRoster(ctx.db, sectionId)).map((r) => r.studentId));
      const seen = new Set<string>();
      body.marks.forEach((m, i) => {
        if (!roster.has(m.studentId))
          throw invalid(`marks.${i}.studentId`, `Not in ${place.classLabel} ${place.sectionName}.`);
        if (seen.has(m.studentId))
          throw invalid(`marks.${i}.studentId`, 'This student is in the list twice.');
        seen.add(m.studentId);
        if (parts.length) {
          if (!m.parts) throw invalid(`marks.${i}.parts`, 'Enter this paper part by part.');
          const done = new Set<number>();
          m.parts.forEach((x, j) => {
            const part = parts[x.part];
            if (!part) throw invalid(`marks.${i}.parts.${j}.part`, 'This paper has no such part.');
            if (done.has(x.part))
              throw invalid(`marks.${i}.parts.${j}.part`, 'This part is in the list twice.');
            done.add(x.part);
            if (x.marks === null) return;
            if (x.marks > part.maxMarks)
              throw invalid(`marks.${i}.parts.${j}.marks`, `More than ${part.maxMarks}`);
            if (!half && !Number.isInteger(x.marks))
              throw invalid(`marks.${i}.parts.${j}.marks`, 'Whole marks only');
          });
          return;
        }
        if (m.parts) throw invalid(`marks.${i}.parts`, 'This paper has no parts.');
        if (m.marks === null) return;
        if (m.marks > paper.maxMarks)
          throw invalid(`marks.${i}.marks`, `More than ${paper.maxMarks}`);
        if (!half && !Number.isInteger(m.marks))
          throw invalid(`marks.${i}.marks`, 'Whole marks only');
      });

      const sheetLabel = `${place.classLabel} ${place.sectionName} · ${paper.subject.code}`;
      /** Papers with parts: save the changed parts and work the paper's mark out again. */
      const saveParts = async (tx: Tx) => {
        const ids = [...seen];
        const [beforeParts, beforePaper] = await Promise.all([
          examsRepo.partMarks(tx, paperId, ids),
          examsRepo.marks(tx, paperId, sectionId, ids),
        ]);
        const was = new Map(beforePaper.map((m) => [m.studentId, m]));
        const wasParts = new Map<string, Array<(MarkCell & { sectionId: string }) | null>>();
        for (const m of beforeParts) {
          if (!wasParts.has(m.studentId))
            wasParts.set(
              m.studentId,
              parts.map(() => null),
            );
          wasParts.get(m.studentId)![m.part] = { ...cell(m), sectionId: m.sectionId };
        }
        const log: Array<{ studentId: string; before: unknown; after: unknown }> = [];
        for (const m of body.marks) {
          const old = wasParts.get(m.studentId) ?? parts.map(() => null);
          const next: Array<MarkCell | null> = old.map((c) =>
            c ? { marks: c.marks, code: c.code } : null,
          );
          let touched = false;
          for (const x of m.parts!) {
            const c = old[x.part] ?? null;
            const empty = x.marks === null && x.code === null;
            const same =
              (c === null && empty) ||
              (c !== null && c.marks === x.marks && c.code === x.code && c.sectionId === sectionId);
            if (same) continue;
            touched = true;
            const k = { paperId, studentId: m.studentId, part: x.part };
            if (empty) {
              await examsRepo.deletePartMark(tx, k);
              next[x.part] = null;
            } else {
              await examsRepo.upsertPartMark(tx, k, {
                sectionId,
                marks: x.marks,
                code: x.code,
                actorId: meta.actorId,
              });
              next[x.part] = { marks: x.marks, code: x.code };
            }
          }
          if (!touched) continue;
          const total = paperFromParts(next);
          const b = was.get(m.studentId);
          if (!total) {
            if (b) await examsRepo.deleteMarks(tx, paperId, [m.studentId]);
          } else if (
            !b ||
            cell(b).marks !== total.marks ||
            cell(b).code !== total.code ||
            b.sectionId !== sectionId
          )
            await examsRepo.upsertMark(tx, paperId, m.studentId, {
              sectionId,
              marks: total.marks,
              code: total.code,
              actorId: meta.actorId,
            });
          log.push({
            studentId: m.studentId,
            before: old.map((c) => (c ? { marks: c.marks, code: c.code } : null)),
            after: next,
          });
        }
        if (!log.length) return false;
        await ctx.audit.record(tx, meta, {
          action: 'exams.marks.update',
          entity: 'exam_paper',
          entityId: paperId,
          before: {
            exam: exam.name,
            sheet: sheetLabel,
            parts: log.map((l) => ({ studentId: l.studentId, parts: l.before })),
          },
          after: {
            exam: exam.name,
            sheet: sheetLabel,
            parts: log.map((l) => ({ studentId: l.studentId, parts: l.after })),
          },
        });
        return true;
      };

      const changed = await ctx.db.$transaction(async (tx) => {
        await examsRepo.lockPaper(tx, paperId);
        const status = ((await examsRepo.sheet(tx, paperId, sectionId))?.status ??
          'draft') as SheetStatus;
        if (status !== 'draft') throw errors.conflict(NOT_DRAFT[status]);
        if (parts.length) return saveParts(tx);
        const before = new Map(
          (await examsRepo.marks(tx, paperId, sectionId, [...seen])).map((m) => [m.studentId, m]),
        );
        const diff = body.marks.filter((m) => {
          const b = before.get(m.studentId);
          const was = cell(b);
          return (
            was.marks !== m.marks ||
            was.code !== m.code ||
            // Marked in another section before moving here: the sheet it belongs to changes.
            (b !== undefined && b.sectionId !== sectionId && (m.marks !== null || m.code !== null))
          );
        });
        if (!diff.length) return false;
        const clear = diff.filter((m) => m.marks === null && m.code === null);
        if (clear.length)
          await examsRepo.deleteMarks(
            tx,
            paperId,
            clear.map((m) => m.studentId),
          );
        for (const m of diff)
          if (m.marks !== null || m.code !== null)
            await examsRepo.upsertMark(tx, paperId, m.studentId, {
              sectionId,
              marks: m.marks,
              code: m.code,
              actorId: meta.actorId,
            });
        await ctx.audit.record(tx, meta, {
          action: 'exams.marks.update',
          entity: 'exam_paper',
          entityId: paperId,
          before: {
            exam: exam.name,
            sheet: `${place.classLabel} ${place.sectionName} · ${paper.subject.code}`,
            marks: diff.map((m) => ({ studentId: m.studentId, ...cell(before.get(m.studentId)) })),
          },
          after: {
            exam: exam.name,
            sheet: `${place.classLabel} ${place.sectionName} · ${paper.subject.code}`,
            marks: diff.map((m) => ({ studentId: m.studentId, marks: m.marks, code: m.code })),
          },
        });
        return true;
      });
      if (changed) ctx.sse.broadcast('exams.changed', { id: exam.id });
      return build(who, paperId, sectionId);
    },

    /** Move a sheet along the flow: submit, check, return (send back), lock, unlock. */
    async act(
      who: Principal,
      paperId: string,
      sectionId: string,
      body: ActionBody,
      meta: AuditRequestMeta,
    ): Promise<MarkSheet> {
      const { paper, place, exam } = await sheetOf(who, paperId, sectionId);
      const { action, reason } = body;
      const date = fromDbDate(paper.date);
      const label = `${paper.subject.name} marks of ${place.classLabel} ${place.sectionName}`;
      const link = `/exams/${exam.id}/marks?sheet=${paperId}.${sectionId}`;
      await ctx.db.$transaction(async (tx) => {
        await examsRepo.lockPaper(tx, paperId);
        const flow = await examsRepo.sheet(tx, paperId, sectionId);
        const status = (flow?.status ?? 'draft') as SheetStatus;
        if (!FLOW[action].from.includes(status))
          throw errors.conflict(`These marks are ${status}; they can't be ${VERB[action]} now.`);
        if (!(await mayDo(who, exam.academicYearId, sectionId, status)).includes(action))
          throw errors.forbidden(action === 'check' ? P.marksCheck : P.marksLock);
        if (action === 'unlock') {
          // Published marks stay put: unpublish first (exams.md §13 (8)).
          const out = await resultsRepo.publishedWithExam(tx, exam.id, paper.classId);
          if (out.length)
            throw errors.conflict(
              `${out.join(', ')} ${out.length === 1 ? 'is' : 'are'} published for ${place.classLabel}. Unpublish ${out.length === 1 ? 'it' : 'them'} first.`,
            );
        }
        if (action === 'submit') {
          if (todayIst() < date)
            throw errors.conflict(`Marks open on ${showDay(date)}, the day of the paper.`);
          const roster = await sectionRoster(ctx.db, sectionId);
          if (!roster.length) throw errors.conflict('No students in this section.');
          const marked = new Set(
            (
              await examsRepo.marks(
                tx,
                paperId,
                sectionId,
                roster.map((r) => r.studentId),
              )
            ).map((m) => m.studentId),
          );
          const missing = roster.filter((r) => !marked.has(r.studentId)).length;
          if (missing)
            throw errors.conflict(
              (paper.parts as PaperPart[]).length
                ? `${missing} ${missing === 1 ? 'student has' : 'students have'} no mark for the paper yet. Every part needs marks or AB, or ML / EX on all of its parts.`
                : `${missing} ${missing === 1 ? 'student has' : 'students have'} no mark yet. Enter marks or AB / ML / EX for everyone first.`,
            );
        }
        const now = new Date();
        const to = FLOW[action].to;
        await examsRepo.saveSheet(tx, paperId, sectionId, {
          status: to,
          updatedBy: meta.actorId,
          ...(action === 'submit'
            ? { submittedBy: meta.actorId, submittedAt: now, note: null }
            : action === 'check'
              ? { checkedBy: meta.actorId, checkedAt: now }
              : action === 'lock'
                ? { lockedBy: meta.actorId, lockedAt: now }
                : { note: reason }),
        });
        await ctx.audit.record(tx, meta, {
          action: `exams.sheet.${action}`,
          entity: 'exam_paper',
          entityId: paperId,
          before: { sheet: label, exam: exam.name, sectionId, status },
          after: { sheet: label, exam: exam.name, sectionId, status: to, reason },
        });
        // Tell the next person in the flow (never the actor).
        const tell = (ids: Array<string | null | undefined>) =>
          [...new Set(ids)].filter((x): x is string => Boolean(x) && x !== meta.actorId);
        if (action === 'submit') {
          const teachers = tell(await ctx.scopes.classTeachersOf(sectionId));
          if (teachers.length)
            await notify(tx, {
              userIds: teachers,
              type: 'exams.sheet.submitted',
              title: `${label} submitted`,
              body: `${exam.name}: ready for you to check.`,
              link,
              dedupeKey: `exams.sheet.submitted:${paperId}:${sectionId}:${now.getTime()}`,
            });
        } else if (action === 'return' || action === 'unlock') {
          const back = tell([flow?.submittedBy]);
          if (back.length)
            await notify(tx, {
              userIds: back,
              type: `exams.sheet.${action}`,
              title: `${label} ${VERB[action]}`,
              body: `${exam.name}: ${reason}`,
              link,
              dedupeKey: `exams.sheet.${action}:${paperId}:${sectionId}:${now.getTime()}`,
            });
        }
      });
      ctx.sse.broadcast('exams.changed', { id: exam.id });
      return build(who, paperId, sectionId);
    },

    async settings(who: Principal): Promise<ExamSettings> {
      return {
        halfMarks: await halfMarks(),
        canManage: scopeFor(who, P.examManage) !== null,
      };
    },

    async putSettings(
      who: Principal,
      body: { halfMarks: boolean },
      meta: AuditRequestMeta,
    ): Promise<ExamSettings> {
      const was = await halfMarks();
      if (was !== body.halfMarks) {
        if (!body.halfMarks) {
          const n = await examsRepo.countHalfMarks(ctx.db);
          if (n)
            throw errors.conflict(
              `${n} ${n === 1 ? 'mark has' : 'marks have'} a half. Change ${n === 1 ? 'it' : 'them'} first.`,
            );
        }
        await ctx.db.$transaction(async (tx) => {
          await examsRepo.saveSettings(tx, tenant.requireSchoolId(), {
            halfMarks: body.halfMarks,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'exams.settings.update',
            entity: 'exam_settings',
            entityId: null,
            before: { halfMarks: was },
            after: { halfMarks: body.halfMarks },
          });
        });
        ctx.sse.broadcast('exams.changed', { id: null });
      }
      return this.settings(who);
    },
  };
}
