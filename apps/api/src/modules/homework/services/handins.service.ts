import {
  HOMEWORK_HAND_IN_MAX_BYTES,
  HOMEWORK_HAND_IN_MAX_FILES,
  HOMEWORK_MARK_LABEL,
  HOMEWORK_PERMISSIONS,
  todayIst,
  type ChildHandInView,
  type HandIn,
  type HandInFileUploadSchema,
  type HandInReviewSchema,
  type HomeworkHandIns,
  type HomeworkMark,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { isGuardianOf, parentLogins, placements, sectionRoster } from '../../students/index.js';
import {
  fromDbDate,
  homeworkRepo,
  type HandInRow,
  type HomeworkRow,
} from '../repo/homework.repo.js';
import { homeworkService } from './homework.service.js';

/** IST calendar day of an instant. */
const istDay = (d: Date) => todayIst(d);

/**
 * Hand-ins (homework.md §13 (2)–(3), (10)–(13)). Slice 2: a parent hands in a child's homework from
 * the parent app — text and up to 5 photos / PDFs of 10 MB each. It is a draft until they press
 * Hand in; then it is final for the parent and Late if handed in on a day after the due date.
 * Slice 3: whoever may manage the homework reviews it (mark + remark) or sends it back to redo
 * with a note (draft again); the child's parents are told. A closed homework takes no hand-ins.
 */
export function handInsService(ctx: PlatformContext) {
  const db = ctx.db;
  const homework = homeworkService(ctx);

  /** `forStaff`: drafts the teacher sent back show only the note, not the redo in progress. */
  const view = (h: HandInRow, forStaff = false): HandIn => {
    const hidden = forStaff && h.status === 'draft';
    return {
      id: h.id,
      status: h.status as HandIn['status'],
      text: hidden ? null : h.text,
      files: hidden
        ? []
        : h.files.map((f) => ({
            id: f.id,
            fileName: f.fileName,
            mime: f.mime,
            size: f.size,
            url: ctx.files.link(f.fileId),
          })),
      handedInAt: h.handedInAt?.toISOString() ?? null,
      late: h.late,
      review:
        h.status === 'reviewed' && h.reviewMark && h.reviewedAt
          ? {
              mark: h.reviewMark as HomeworkMark,
              remark: h.reviewRemark,
              reviewedAt: h.reviewedAt.toISOString(),
            }
          : null,
      returned:
        h.status === 'draft' && h.returnNote && h.returnedAt
          ? { note: h.returnNote, returnedAt: h.returnedAt.toISOString() }
          : null,
    };
  };

  /** The homework, if this parent's child is in its section now; otherwise 404. */
  async function childHomework(who: Principal, studentId: string, homeworkId: string) {
    if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
    const hw = await homeworkRepo.find(db, homeworkId);
    const sectionId = (await placements(db, [studentId])).get(studentId)?.sectionId;
    if (!hw || hw.sectionId !== sectionId) throw errors.notFound('Homework');
    return hw;
  }

  async function childView(studentId: string, hw: HomeworkRow) {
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
        closed: hw.closedAt !== null,
        files: homework.fileLinks(hw),
        resources: (await homework.resourcesOf([hw], true)).get(hw.id) ?? [],
      },
      handIn: h ? view(h) : null,
    } satisfies ChildHandInView;
  }

  const alreadyIn = () =>
    new AppError('CONFLICT', 409, 'This homework is already handed in and can’t be changed.');
  const closed = () =>
    new AppError('CONFLICT', 409, 'The teacher has closed this homework to hand-ins.');

  /** A draft the parent may still change: open homework, not handed in. */
  async function lockDraft(tx: Tx, hw: HomeworkRow, studentId: string, actorId: string | null) {
    const locked = await homeworkRepo.lock(tx, hw.id);
    if (!locked) throw errors.notFound('Homework');
    if (locked.closedAt) throw closed();
    const h = await homeworkRepo.lockHandIn(tx, hw.id, studentId, actorId);
    if (h.status !== 'draft') throw alreadyIn();
    return h;
  }

  /** The child's parents who can see homework in the parent app. */
  async function parentsOfChild(studentId: string) {
    const [logins, holders] = await Promise.all([
      parentLogins(db, [studentId]),
      usersHolding(db, HOMEWORK_PERMISSIONS.childRead, ['parent']),
    ]);
    const ok = new Set(holders.map((u) => u.id));
    return (logins[0]?.userIds ?? []).filter((id) => ok.has(id));
  }

  /** Teacher actions on one child's handed-in work. */
  async function teacherAct(
    who: Principal,
    homeworkId: string,
    studentId: string,
    fn: (tx: Tx, hw: HomeworkRow, h: HandInRow) => Promise<void>,
  ): Promise<HomeworkHandIns> {
    const hw = await homework.loadForManage(who, homeworkId);
    const existing = await homeworkRepo.handIn(db, homeworkId, studentId);
    if (!existing || existing.status === 'draft')
      throw errors.notFound('Handed-in homework for this student');
    await db.$transaction(async (tx) => {
      const locked = await homeworkRepo.lock(tx, homeworkId);
      const h = await homeworkRepo.lockHandIn(tx, homeworkId, studentId, null);
      if (!locked || h.status === 'draft') throw errors.notFound('Handed-in homework');
      await fn(tx, locked, h);
    });
    return forHomework(who, hw.id);
  }

  async function forHomework(who: Principal, homeworkId: string): Promise<HomeworkHandIns> {
    const hw = await homework.loadForRead(who, homeworkId);
    const [roster, rows] = await Promise.all([
      sectionRoster(db, hw.sectionId),
      homeworkRepo.staffHandIns(db, homeworkId),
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
      return { ...s, handIn: h ? view(h, true) : null };
    });
    const isIn = (s: (typeof students)[number]) => !!s.handIn && s.handIn.status !== 'draft';
    const handedIn = students.filter(isIn).length;
    return {
      today: todayIst(),
      homework: hw.view,
      counts: {
        handedIn,
        reviewed: students.filter((s) => s.handIn?.status === 'reviewed').length,
        late: students.filter((s) => isIn(s) && s.handIn!.late).length,
        sentBack: students.filter((s) => s.handIn?.returned).length,
        notYet: students.length - handedIn,
      },
      students,
    };
  }

  return {
    forHomework,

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
        const h = await lockDraft(tx, hw, studentId, meta.actorId);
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
        const h = await lockDraft(tx, hw, studentId, meta.actorId);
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
        const h = await lockDraft(tx, hw, studentId, meta.actorId);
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
        const h = await lockDraft(tx, hw, studentId, meta.actorId);
        if (!h.text && !h.files.length)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            'Write an answer or add a photo or PDF before handing in.',
          );
        const now = new Date();
        // A redo is judged on when it is handed in again (§13 (11)).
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
          after: {
            homeworkId: hw.id,
            studentId,
            files: h.files.length,
            late,
            redo: h.returnNote !== null,
          },
        });
      });
      return childView(studentId, hw);
    },

    /** Mark + remark on handed-in work (again if already reviewed); parents are told. */
    async review(
      who: Principal,
      homeworkId: string,
      studentId: string,
      body: z.output<typeof HandInReviewSchema>,
      meta: AuditRequestMeta,
    ) {
      const parents = await parentsOfChild(studentId);
      return teacherAct(who, homeworkId, studentId, async (tx, hw, h) => {
        await homeworkRepo.updateHandIn(tx, h.id, {
          status: 'reviewed',
          reviewMark: body.mark,
          reviewRemark: body.remark ?? null,
          reviewedAt: new Date(),
          reviewedBy: meta.actorId,
        });
        const told = await notify(tx, {
          userIds: parents,
          type: 'homework.hand_in.reviewed',
          title: words(
            '{subject} homework checked: {mark}',
            { subject: hw.subject.name, mark: HOMEWORK_MARK_LABEL[body.mark] },
            ['mark'],
          ),
          body: hw.title,
          link: familyLink('homework.child', studentId),
          data: { homeworkId: hw.id, studentId },
          dedupeKey: `homework.reviewed:${h.id}:${Date.now()}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.review',
          entity: 'homework_hand_in',
          entityId: h.id,
          before: { status: h.status, mark: h.reviewMark },
          after: { status: 'reviewed', mark: body.mark, hasRemark: !!body.remark, notified: told },
        });
      });
    },

    /** Back to a draft with a note, so the parent can redo it; parents are told. */
    async sendBack(
      who: Principal,
      homeworkId: string,
      studentId: string,
      note: string,
      meta: AuditRequestMeta,
    ) {
      const parents = await parentsOfChild(studentId);
      return teacherAct(who, homeworkId, studentId, async (tx, hw, h) => {
        if (hw.closedAt)
          throw new AppError(
            'CONFLICT',
            409,
            'This homework is closed. Reopen it so the work can be handed in again.',
          );
        await homeworkRepo.updateHandIn(tx, h.id, {
          status: 'draft',
          handedInAt: null,
          handedInBy: null,
          late: false,
          reviewMark: null,
          reviewRemark: null,
          reviewedAt: null,
          reviewedBy: null,
          returnNote: note,
          returnedAt: new Date(),
          returnedBy: meta.actorId,
        });
        const told = await notify(tx, {
          userIds: parents,
          type: 'homework.hand_in.returned',
          title: words('{subject} homework sent back to redo', { subject: hw.subject.name }),
          body: note,
          link: familyLink('homework.child', studentId),
          data: { homeworkId: hw.id, studentId },
          dedupeKey: `homework.returned:${h.id}:${Date.now()}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.hand_in.send_back',
          entity: 'homework_hand_in',
          entityId: h.id,
          before: { status: h.status, mark: h.reviewMark, late: h.late },
          after: { status: 'draft', notified: told },
        });
      });
    },
  };
}
