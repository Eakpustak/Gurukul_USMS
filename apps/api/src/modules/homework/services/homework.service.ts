import {
  HOMEWORK_HAND_IN_MAX_BYTES,
  HOMEWORK_MAX_FILES,
  HOMEWORK_MAX_RESOURCES,
  type HomeworkResource,
  type HandInFileUploadSchema,
  type HomeworkMark,
  HOMEWORK_PARENT_PAST_DAYS,
  HOMEWORK_PERMISSIONS,
  todayIst,
  type ChildHomework,
  type Homework,
  type HomeworkInputSchema,
  type HomeworkOptions,
  type HomeworkUpdateSchema,
  familyLink,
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
import { getSectionPlacement, listYearClasses, sectionSubjects } from '../../academics/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { linkableResource, linkedResources } from '../../library/index.js';
import { isGuardianOf, parentsInSections, placements } from '../../students/index.js';
import { fromDbDate, homeworkRepo, toDbDate, type HomeworkRow } from '../repo/homework.repo.js';

const P = HOMEWORK_PERMISSIONS;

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

/** What the audit log keeps: never the details text (it is for parents and may name people). */
const auditShape = (h: HomeworkRow) => ({
  sectionId: h.sectionId,
  subjectId: h.subjectId,
  title: h.title,
  dueOn: fromDbDate(h.dueOn),
});

/**
 * Homework slice 1 (homework.md §13). `homework:homework:manage` with scope all (office,
 * principal) sets homework anywhere; own-class = the subject teacher's own subject in their own
 * sections, plus any subject of a section they are class teacher of (the same rule as marks
 * entry). Read follows the same sections. Parents see their child's current section.
 */
export function homeworkService(ctx: PlatformContext) {
  const db = ctx.db;

  async function currentYear() {
    const y = await academicYearOn(db, todayIst());
    if (!y) throw errors.conflict('There is no academic year for today. Set one up in Settings.');
    return y;
  }

  /**
   * What the user may do this year: `null` = every section and subject; otherwise class-teacher
   * sections (any subject) and subject-teacher (section, subject) pairs.
   */
  async function reach(who: Principal, permission: string, yearId: string) {
    const scope = scopeFor(who, permission);
    if (scope === 'all') return null;
    if (scope !== 'own-class')
      return {
        classSecs: new Set<string>(),
        pairs: new Set<string>(),
        subjectSecs: new Set<string>(),
      };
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
  const mayTouch = (r: Reach, sectionId: string, subjectId: string) =>
    r === null || r.classSecs.has(sectionId) || r.pairs.has(`${sectionId}:${subjectId}`);
  const maySee = (r: Reach, sectionId: string) =>
    r === null || r.classSecs.has(sectionId) || r.subjectSecs.has(sectionId);

  async function sectionLabel(sectionId: string) {
    const p = await getSectionPlacement(db, sectionId);
    return p ? { label: `${p.classLabel}-${p.sectionName}`, yearId: p.yearId } : null;
  }

  async function view(rows: HomeworkRow[], manage: Reach): Promise<Homework[]> {
    const labels = new Map<string, string>();
    for (const id of new Set(rows.map((r) => r.sectionId)))
      labels.set(id, (await sectionLabel(id))?.label ?? '');
    const [counts, resources] = await Promise.all([
      homeworkRepo.handedInCounts(
        db,
        rows.map((r) => r.id),
      ),
      resourcesOf(rows, false),
    ]);
    return rows.map((h) => ({
      handIns: counts.get(h.id) ?? 0,
      id: h.id,
      sectionId: h.sectionId,
      sectionLabel: labels.get(h.sectionId) ?? '',
      subjectId: h.subjectId,
      subjectName: h.subject.name,
      title: h.title,
      details: h.details,
      setOn: fromDbDate(h.setOn),
      dueOn: fromDbDate(h.dueOn),
      setBy: null,
      canManage: mayTouch(manage, h.sectionId, h.subjectId),
      closedAt: h.closedAt?.toISOString() ?? null,
      files: fileLinks(h),
      resources: resources.get(h.id) ?? [],
      updatedAt: h.updatedAt.toISOString(),
    }));
  }

  /** The teacher's attachments with short-lived links. */
  const fileLinks = (h: HomeworkRow) =>
    h.files.map((f) => ({
      id: f.id,
      fileName: f.fileName,
      mime: f.mime,
      size: f.size,
      url: ctx.files.link(f.fileId),
    }));

  /**
   * Linked library resources per homework (homework.md §13 (15)–(19)): none while the Library
   * module is off; parents see published ones only.
   */
  async function resourcesOf(rows: HomeworkRow[], forParent: boolean) {
    const out = new Map<string, HomeworkResource[]>();
    const ids = [...new Set(rows.flatMap((h) => h.resources.map((x) => x.resourceId)))];
    if (!ids.length || !ctx.registry.isEnabled('library')) return out;
    const cards = new Map(
      (await linkedResources(db, ctx.files, ids, forParent)).map((c) => [c.id, c]),
    );
    for (const h of rows)
      out.set(
        h.id,
        h.resources.flatMap((x) => cards.get(x.resourceId) ?? []),
      );
    return out;
  }

  /** Loads active homework the user may manage, or throws 404 / 403. */
  async function loadForManage(who: Principal, id: string) {
    const h = await homeworkRepo.find(db, id);
    if (!h) throw errors.notFound('Homework');
    const r = await reach(who, P.manage, h.academicYearId);
    if (!maySee(r, h.sectionId) && !mayTouch(r, h.sectionId, h.subjectId))
      throw errors.notFound('Homework');
    if (!mayTouch(r, h.sectionId, h.subjectId))
      throw errors.forbidden(`${P.manage} (own subject or own class)`);
    return h;
  }

  /** The section's parents who can use the parent app's homework. */
  async function parentsOf(sectionId: string) {
    const [inSection, holders] = await Promise.all([
      parentsInSections(db, [sectionId]),
      usersHolding(db, P.childRead, ['parent']),
    ]);
    const ok = new Set(holders.map((u) => u.id));
    return inSection.filter((id) => ok.has(id));
  }

  /** Close / reopen / attach / detach, then the fresh view; audited. */
  async function change(
    who: Principal,
    id: string,
    meta: AuditRequestMeta,
    action: string,
    fn: (tx: Tx, h: HomeworkRow) => Promise<object>,
  ): Promise<Homework> {
    await loadForManage(who, id);
    await db.$transaction(async (tx) => {
      const h = await homeworkRepo.lock(tx, id);
      if (!h) throw errors.notFound('Homework');
      const after = await fn(tx, h);
      await ctx.audit.record(tx, meta, { action, entity: 'homework', entityId: id, after });
    });
    const h = (await homeworkRepo.find(db, id))!;
    return (await view([h], await reach(who, P.manage, h.academicYearId)))[0]!;
  }

  return {
    loadForManage,
    fileLinks,
    resourcesOf,

    /** Links a published library resource of the homework's year (rule 15–16). */
    async linkResource(who: Principal, id: string, resourceId: string, meta: AuditRequestMeta) {
      if (!ctx.registry.isEnabled('library'))
        throw errors.conflict('Turn on the Library module to link library material.');
      const now = await loadForManage(who, id);
      // Already linked: nothing to do or audit.
      if (now.resources.some((x) => x.resourceId === resourceId))
        return (await view([now], await reach(who, P.manage, now.academicYearId)))[0]!;
      return change(who, id, meta, 'homework.homework.resource_link', async (tx, h) => {
        if (h.resources.some((x) => x.resourceId === resourceId)) return { resourceId };
        if (h.resources.length >= HOMEWORK_MAX_RESOURCES)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Up to ${HOMEWORK_MAX_RESOURCES} library items. Remove one to add another.`,
          );
        const r = await linkableResource(tx, resourceId);
        if (!r || r.academicYearId !== h.academicYearId)
          throw invalid('resourceId', 'Choose published library material of this academic year');
        await homeworkRepo.addResource(tx, {
          homeworkId: id,
          resourceId,
          createdBy: meta.actorId,
        });
        return { resourceId, title: r.title };
      });
    },

    /** Unlinks a resource (works with the Library module off too). */
    async unlinkResource(who: Principal, id: string, resourceId: string, meta: AuditRequestMeta) {
      return change(who, id, meta, 'homework.homework.resource_unlink', async (tx, h) => {
        const link = h.resources.find((x) => x.resourceId === resourceId);
        if (!link) throw errors.notFound('Library item');
        await homeworkRepo.removeResource(tx, link.id);
        return { resourceId };
      });
    },

    async close(who: Principal, id: string, meta: AuditRequestMeta) {
      return change(who, id, meta, 'homework.homework.close', async (tx, h) => {
        if (h.closedAt) return { closed: true };
        await homeworkRepo.update(tx, id, { closedAt: new Date(), closedBy: meta.actorId });
        return { closed: true };
      });
    },

    async reopen(who: Principal, id: string, meta: AuditRequestMeta) {
      return change(who, id, meta, 'homework.homework.reopen', async (tx, h) => {
        if (h.closedAt) await homeworkRepo.update(tx, id, { closedAt: null, closedBy: null });
        return { closed: false };
      });
    },

    async addFile(
      who: Principal,
      id: string,
      body: z.output<typeof HandInFileUploadSchema>,
      meta: AuditRequestMeta,
    ) {
      return change(who, id, meta, 'homework.homework.file_add', async (tx, h) => {
        if (h.files.length >= HOMEWORK_MAX_FILES)
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Up to ${HOMEWORK_MAX_FILES} files. Remove one to add another.`,
          );
        const file = await ctx.files.store(tx, {
          data: Buffer.from(body.file, 'base64'),
          fileName: body.fileName,
          kind: 'document',
          maxBytes: HOMEWORK_HAND_IN_MAX_BYTES,
          ownerType: 'homework',
          ownerId: id,
          actorId: meta.actorId,
        });
        const row = await homeworkRepo.addHomeworkFile(tx, {
          homeworkId: id,
          fileId: file.id,
          fileName: file.originalName,
          mime: file.mime,
          size: file.size,
          createdBy: meta.actorId,
        });
        return { fileId: row.id, size: file.size, sha256: file.sha256 };
      });
    },

    async removeFile(who: Principal, id: string, fileId: string, meta: AuditRequestMeta) {
      return change(who, id, meta, 'homework.homework.file_remove', async (tx, h) => {
        const f = h.files.find((x) => x.id === fileId);
        if (!f) throw errors.notFound('File');
        await homeworkRepo.removeHomeworkFile(tx, f.id);
        await ctx.files.remove(tx, f.fileId);
        return { fileId: f.id };
      });
    },

    /** Active homework in a section the user can see (slice 2: hand-ins), or 404 / 403. */
    async loadForRead(who: Principal, id: string) {
      const h = await homeworkRepo.find(db, id);
      if (!h) throw errors.notFound('Homework');
      const [see, manage] = await Promise.all([
        reach(who, P.read, h.academicYearId),
        reach(who, P.manage, h.academicYearId),
      ]);
      if (!maySee(see, h.sectionId) && !maySee(manage, h.sectionId))
        throw errors.notFound('Homework');
      return { sectionId: h.sectionId, view: (await view([h], manage))[0]! };
    },

    async options(who: Principal): Promise<HomeworkOptions> {
      const today = todayIst();
      // No year set up yet: nothing to choose (not an error; the page shows its empty state).
      const year = await academicYearOn(db, today);
      if (!year) return { today, sections: [] };
      const [see, manage, classes] = await Promise.all([
        reach(who, P.read, year.id),
        reach(who, P.manage, year.id),
        listYearClasses(db, year.id),
      ]);
      return {
        today,
        sections: classes.flatMap((c) =>
          c.sections
            .filter((s) => maySee(see, s.id) || maySee(manage, s.id))
            .map((s) => ({
              id: s.id,
              label: `${c.label}-${s.name}`,
              subjects: c.subjects.map((x) => ({
                id: x.id,
                name: x.name,
                canSet: mayTouch(manage, s.id, x.id),
              })),
            })),
        ),
      };
    },

    async list(who: Principal, q: { sectionId: string; from?: string; to?: string }) {
      const place = await sectionLabel(q.sectionId);
      if (!place) throw errors.notFound('Section');
      const [see, manage] = await Promise.all([
        reach(who, P.read, place.yearId),
        reach(who, P.manage, place.yearId),
      ]);
      if (!maySee(see, q.sectionId) && !maySee(manage, q.sectionId))
        throw errors.forbidden(`${P.read} (own class)`);
      return { data: await view(await homeworkRepo.list(db, [q.sectionId], q.from, q.to), manage) };
    },

    async create(
      who: Principal,
      body: z.output<typeof HomeworkInputSchema>,
      meta: AuditRequestMeta,
    ): Promise<Homework> {
      const today = todayIst();
      const year = await currentYear();
      const place = await sectionLabel(body.sectionId);
      if (!place || place.yearId !== year.id)
        throw invalid('sectionId', 'Choose a section of this academic year');
      if (!(await sectionSubjects(db, body.sectionId)).some((s) => s.id === body.subjectId))
        throw invalid('subjectId', 'This subject isn’t taught in that class');
      const r = await reach(who, P.manage, year.id);
      if (!mayTouch(r, body.sectionId, body.subjectId))
        throw errors.forbidden(`${P.manage} (own subject or own class)`);
      if (body.dueOn < today) throw invalid('dueOn', 'The due date can’t be before today');
      if (body.dueOn > year.endDate) throw invalid('dueOn', 'Within this academic year');

      const parents = await parentsOf(body.sectionId);
      const h = await db.$transaction(async (tx) => {
        const created = await homeworkRepo.create(tx, {
          academicYearId: year.id,
          sectionId: body.sectionId,
          subjectId: body.subjectId,
          title: body.title,
          details: body.details ?? null,
          setOn: toDbDate(today),
          dueOn: toDbDate(body.dueOn),
          setBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        const told = await notify(tx, {
          userIds: parents,
          type: 'homework.homework.set',
          title: words('{subject} homework: {title}', {
            subject: created.subject.name,
            title: created.title,
          }),
          body: words('Due {date}', { date: day(body.dueOn) }),
          link: familyLink('homework.child'),
          data: { homeworkId: created.id },
          dedupeKey: `homework.set:${created.id}`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.homework.create',
          entity: 'homework',
          entityId: created.id,
          after: { ...auditShape(created), notified: told },
        });
        return created;
      });
      return (await view([h], r))[0]!;
    },

    async update(
      who: Principal,
      id: string,
      body: z.output<typeof HomeworkUpdateSchema>,
      meta: AuditRequestMeta,
    ): Promise<Homework> {
      const before = await loadForManage(who, id);
      const year = await currentYear();
      if (body.dueOn !== undefined) {
        const today = todayIst();
        const setOn = fromDbDate(before.setOn);
        // A date already passed can stay as it is; a new one can't be in the past.
        if (body.dueOn !== fromDbDate(before.dueOn) && body.dueOn < today)
          throw invalid('dueOn', 'The due date can’t be before today');
        if (body.dueOn < setOn) throw invalid('dueOn', 'Not before the day it was set');
        if (before.academicYearId === year.id && body.dueOn > year.endDate)
          throw invalid('dueOn', 'Within this academic year');
      }
      const h = await db.$transaction(async (tx) => {
        const after = await homeworkRepo.update(tx, id, {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.details !== undefined ? { details: body.details } : {}),
          ...(body.dueOn !== undefined ? { dueOn: toDbDate(body.dueOn) } : {}),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'homework.homework.update',
          entity: 'homework',
          entityId: id,
          before: auditShape(before),
          after: { ...auditShape(after), detailsChanged: body.details !== undefined },
        });
        return after;
      });
      return (await view([h], await reach(who, P.manage, h.academicYearId)))[0]!;
    },

    async remove(who: Principal, id: string, meta: AuditRequestMeta) {
      const before = await loadForManage(who, id);
      await db.$transaction(async (tx) => {
        await homeworkRepo.update(tx, id, { status: 'removed', updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'homework.homework.remove',
          entity: 'homework',
          entityId: id,
          before: auditShape(before),
        });
      });
    },

    /** A parent's child: their current section's homework due today or later, and the last 14 days. */
    async child(who: Principal, studentId: string): Promise<ChildHomework> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      const sectionId = (await placements(db, [studentId])).get(studentId)?.sectionId;
      if (!sectionId) return { today, data: [] };
      const rows = await homeworkRepo.list(
        db,
        [sectionId],
        addDays(today, -HOMEWORK_PARENT_PAST_DAYS),
      );
      // Due soonest first among what's still to do, then the most recent past ones.
      const upcoming = rows.filter((r) => fromDbDate(r.dueOn) >= today).reverse();
      const past = rows.filter((r) => fromDbDate(r.dueOn) < today);
      const handIns = new Map(
        (
          await homeworkRepo.childHandIns(
            db,
            studentId,
            rows.map((r) => r.id),
          )
        ).map((x) => [
          x.homeworkId,
          {
            status: x.status as 'draft' | 'handed_in' | 'reviewed',
            late: x.late,
            mark: (x.reviewMark as HomeworkMark | null) ?? null,
            returned: x.status === 'draft' && x.returnNote !== null,
          },
        ]),
      );
      return {
        today,
        data: [...upcoming, ...past].map((h) => ({
          handIn: handIns.get(h.id) ?? null,
          closed: h.closedAt !== null,
          id: h.id,
          subjectName: h.subject.name,
          title: h.title,
          details: h.details,
          setOn: fromDbDate(h.setOn),
          dueOn: fromDbDate(h.dueOn),
        })),
      };
    },
  };
}
