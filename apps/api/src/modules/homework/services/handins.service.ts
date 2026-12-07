import {
  HOMEWORK_HAND_IN_MAX_BYTES,
  HOMEWORK_HAND_IN_MAX_FILES,
  todayIst,
  type ChildHandInView,
  type HandIn,
  type HandInFileUploadSchema,
  type HomeworkHandIns,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { isGuardianOf, placements, sectionRoster } from '../../students/index.js';
import { fromDbDate, homeworkRepo, type HandInRow } from '../repo/homework.repo.js';
import { homeworkService } from './homework.service.js';

/** IST calendar day of an instant. */
const istDay = (d: Date) => todayIst(d);

/**
 * Homework slice 2 (homework.md §13 (2)–(3)): a parent hands in a child's homework from the parent
 * app — text and up to 5 photos / PDFs of 10 MB each. It is a draft until they press Hand in;
 * then it is final for the parent and Late if handed in on a day after the due date. Staff who can
 * see the section see who handed in (drafts count as not yet).
 */
export function handInsService(ctx: PlatformContext) {
  const db = ctx.db;
  const homework = homeworkService(ctx);

  const view = (h: HandInRow): HandIn => ({
    id: h.id,
    status: h.status as HandIn['status'],
    text: h.text,
    files: h.files.map((f) => ({
      id: f.id,
      fileName: f.fileName,
      mime: f.mime,
      size: f.size,
      url: ctx.files.link(f.fileId),
    })),
    handedInAt: h.handedInAt?.toISOString() ?? null,
    late: h.late,
  });

  /** The homework, if this parent's child is in its section now; otherwise 404. */
  async function childHomework(who: Principal, studentId: string, homeworkId: string) {
    if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
    const hw = await homeworkRepo.find(db, homeworkId);
    const sectionId = (await placements(db, [studentId])).get(studentId)?.sectionId;
    if (!hw || hw.sectionId !== sectionId) throw errors.notFound('Homework');
    return hw;
  }

  async function childView(
    studentId: string,
    hw: NonNullable<Awaited<ReturnType<typeof childHomework>>>,
  ) {
    const h = await homeworkRepo.handIn(db, hw.id, studentId);
    return {
      today: todayIst(),
      homework: {
        id: hw.id,
        subjectName: hw.subject.name,
        title: hw.title,
        details: hw.details,
        setOn: fromDbDate(hw.setOn),
        dueOn: fromDbDate(hw.dueOn),
      },
      handIn: h ? view(h) : null,
    } satisfies ChildHandInView;
  }

  const alreadyIn = () =>
    new AppError('CONFLICT', 409, 'This homework is already handed in and can’t be changed.');

  return {
    async child(who: Principal, studentId: string, homeworkId: string): Promise<ChildHandInView> {
      return childView(studentId, await childHomework(who, studentId, homeworkId));
    },

    async saveText(
      who: Principal,
      studentId: string,
      homeworkId: string,
      text: string | null,
      meta: AuditRequestMeta,
    ): Promise<ChildHandInView> {
      const hw = await childHomework(who, studentId, homeworkId);
      await db.$transaction(async (tx) => {
        const h = await homeworkRepo.lockHandIn(tx, hw.id, studentId, meta.actorId);
        if (h.status !== 'draft') throw alreadyIn();
        await homeworkRepo.updateHandIn(tx, h.id, { text });
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.save',
          entity: 'homework_hand_in',
          entityId: h.id,
          after: { homeworkId: hw.id, studentId, hasText: !!text },
        });
      });
      return childView(studentId, hw);
    },

    async addFile(
      who: Principal,
      studentId: string,
      homeworkId: string,
      body: z.output<typeof HandInFileUploadSchema>,
      meta: AuditRequestMeta,
    ): Promise<ChildHandInView> {
      const hw = await childHomework(who, studentId, homeworkId);
      await db.$transaction(async (tx) => {
        const h = await homeworkRepo.lockHandIn(tx, hw.id, studentId, meta.actorId);
        if (h.status !== 'draft') throw alreadyIn();
        if (h.files.length >= HOMEWORK_HAND_IN_MAX_FILES)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Up to ${HOMEWORK_HAND_IN_MAX_FILES} files. Remove one to add another.`,
          );
        const file = await ctx.files.store(tx, {
          data: Buffer.from(body.file, 'base64'),
          fileName: body.fileName,
          kind: 'document',
          maxBytes: HOMEWORK_HAND_IN_MAX_BYTES,
          ownerType: 'homework_hand_in',
          ownerId: h.id,
          actorId: meta.actorId,
        });
        const row = await homeworkRepo.addHandInFile(tx, {
          handInId: h.id,
          fileId: file.id,
          fileName: file.originalName,
          mime: file.mime,
          size: file.size,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.file_add',
          entity: 'homework_hand_in',
          entityId: h.id,
          after: { fileId: row.id, size: file.size, sha256: file.sha256 },
        });
      });
      return childView(studentId, hw);
    },

    async removeFile(
      who: Principal,
      studentId: string,
      homeworkId: string,
      fileId: string,
      meta: AuditRequestMeta,
    ): Promise<ChildHandInView> {
      const hw = await childHomework(who, studentId, homeworkId);
      const existing = await homeworkRepo.handIn(db, hw.id, studentId);
      if (!existing?.files.some((f) => f.id === fileId)) throw errors.notFound('File');
      await db.$transaction(async (tx) => {
        const h = await homeworkRepo.lockHandIn(tx, hw.id, studentId, meta.actorId);
        if (h.status !== 'draft') throw alreadyIn();
        const f = h.files.find((x) => x.id === fileId);
        if (!f) throw errors.notFound('File');
        await homeworkRepo.removeHandInFile(tx, f.id);
        await ctx.files.remove(tx, f.fileId);
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.file_remove',
          entity: 'homework_hand_in',
          entityId: h.id,
          before: { fileId: f.id, size: f.size },
        });
      });
      return childView(studentId, hw);
    },

    async submit(
      who: Principal,
      studentId: string,
      homeworkId: string,
      meta: AuditRequestMeta,
    ): Promise<ChildHandInView> {
      const hw = await childHomework(who, studentId, homeworkId);
      await db.$transaction(async (tx) => {
        const h = await homeworkRepo.lockHandIn(tx, hw.id, studentId, meta.actorId);
        if (h.status !== 'draft') throw alreadyIn();
        if (!h.text && !h.files.length)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            'Write an answer or add a photo or PDF before handing in.',
          );
        const now = new Date();
        const late = istDay(now) > fromDbDate(hw.dueOn);
        await homeworkRepo.updateHandIn(tx, h.id, {
          status: 'handed_in',
          handedInAt: now,
          handedInBy: meta.actorId,
          late,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.submit',
          entity: 'homework_hand_in',
          entityId: h.id,
          after: { homeworkId: hw.id, studentId, files: h.files.length, late },
        });
      });
      return childView(studentId, hw);
    },

    /** Staff: every child of the section with their handed-in work, roll order. */
    async forHomework(who: Principal, homeworkId: string): Promise<HomeworkHandIns> {
      const hw = await homework.loadForRead(who, homeworkId);
      const [roster, rows] = await Promise.all([
        sectionRoster(db, hw.sectionId),
        homeworkRepo.handedIn(db, homeworkId),
      ]);
      const byStudent = new Map(rows.map((r) => [r.studentId, r]));
      // Children who left the section but had handed in still show, after the roster.
      const listed = new Set(roster.map((r) => r.studentId));
      const leftIds = rows.map((r) => r.studentId).filter((id) => !listed.has(id));
      const left = leftIds.length ? await placements(db, leftIds) : new Map();
      const students = [
        ...roster.map((r) => ({ studentId: r.studentId, name: r.name, rollNo: r.rollNo })),
        ...leftIds.map((id) => ({ studentId: id, name: left.get(id)?.name ?? '', rollNo: null })),
      ].map((s) => {
        const h = byStudent.get(s.studentId);
        return { ...s, handIn: h ? view(h) : null };
      });
      const handedIn = students.filter((s) => s.handIn).length;
      return {
        today: todayIst(),
        homework: hw.view,
        counts: {
          handedIn,
          late: students.filter((s) => s.handIn?.late).length,
          notYet: students.length - handedIn,
        },
        students,
      };
    },
  };
}
