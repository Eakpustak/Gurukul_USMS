import {
  classLabel,
  LIBRARY_MAX_BYTES,
  LIBRARY_PERMISSIONS,
  todayIst,
  type ChildLibrary,
  type LibraryOptions,
  type LibraryResource,
  type LibraryResourceCreateSchema,
  type LibraryResourceListQuerySchema,
  type LibraryResourceUpdateSchema,
} from '@usms/shared';
import { v7 as uuidv7 } from 'uuid';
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
import { academicYearOn } from '../../core-settings/index.js';
import { isGuardianOf, placements } from '../../students/index.js';
import { libraryRepo, type ResourceRow } from '../repo/library.repo.js';

const P = LIBRARY_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

type Audience = { schoolWide: boolean; classIds: string[]; sectionIds: string[] };
type Target = { classId: string; sectionId: string | null };

/** What the audit log keeps: never the description text. */
const auditShape = (r: ResourceRow) => ({
  title: r.title,
  kind: r.kind,
  category: r.category,
  subjectId: r.subjectId,
  schoolWide: r.schoolWide,
  targets: r.targets.map((t) => (t.sectionId ? `section:${t.sectionId}` : `class:${t.classId}`)),
  viewOnly: r.viewOnly,
  status: r.status,
});

/**
 * Library slice 1 (library.md §13). `library:resource:manage` with scope all (office, principal)
 * adds anywhere, whole classes and school-wide; own-class (teachers) = chosen sections only, where
 * they teach the resource's subject, or any subject in sections they are class teacher of. Staff
 * read every published resource; drafts and archived ones only where they may manage. Parents see
 * published material for their child's class / section and the whole school.
 */
export function libraryService(ctx: PlatformContext) {
  const db = ctx.db;

  async function currentYear() {
    const y = await academicYearOn(db, todayIst());
    if (!y) throw errors.conflict('There is no academic year for today. Set one up in Settings.');
    return y;
  }

  /** `null` = anywhere; otherwise class-teacher sections and (section, subject) pairs. */
  async function reach(who: Principal, yearId: string) {
    const scope = scopeFor(who, P.manage);
    if (scope === 'all') return null;
    if (scope !== 'own-class') return { classSecs: new Set<string>(), pairs: new Set<string>() };
    const [classSecs, subj] = await Promise.all([
      ctx.scopes.classSections(who.userId, yearId),
      ctx.scopes.subjectSections(who.userId, yearId),
    ]);
    return {
      classSecs: new Set(classSecs),
      pairs: new Set(subj.map((x) => `${x.sectionId}:${x.subjectId}`)),
    };
  }
  type Reach = Awaited<ReturnType<typeof reach>>;

  const mayTarget = (r: Reach, sectionId: string, subjectId: string | null) =>
    r === null ||
    r.classSecs.has(sectionId) ||
    (subjectId !== null && r.pairs.has(`${sectionId}:${subjectId}`));

  const mayManage = (r: Reach, res: ResourceRow) =>
    r === null ||
    (!res.schoolWide &&
      res.targets.length > 0 &&
      res.targets.every((t) => t.sectionId && mayTarget(r, t.sectionId, res.subjectId)));

  /** Checks an audience against the year's classes and the user's reach; returns the targets. */
  async function resolve(
    who: Principal,
    yearId: string,
    audience: Audience,
    subjectId: string | null,
  ): Promise<Target[]> {
    const r = await reach(who, yearId);
    const classes = await listYearClasses(db, yearId);
    const byClass = new Map(classes.map((c) => [c.id, c]));
    const sectionClass = new Map(classes.flatMap((c) => c.sections.map((s) => [s.id, c.id])));

    if (r !== null && (audience.schoolWide || audience.classIds.length))
      throw errors.forbidden(`${P.manage} (teachers choose their own sections)`);
    const targets: Target[] = [];
    for (const classId of new Set(audience.classIds)) {
      if (!byClass.has(classId)) throw invalid('audience', 'Choose classes of this academic year');
      targets.push({ classId, sectionId: null });
    }
    for (const sectionId of new Set(audience.sectionIds)) {
      const classId = sectionClass.get(sectionId);
      if (!classId) throw invalid('audience', 'Choose sections of this academic year');
      // A whole class already covers its sections.
      if (audience.classIds.includes(classId)) continue;
      if (!mayTarget(r, sectionId, subjectId))
        throw errors.forbidden(`${P.manage} (own subject or own class)`);
      targets.push({ classId, sectionId });
    }
    if (subjectId) {
      const classIds = audience.schoolWide ? [...byClass.keys()] : targets.map((t) => t.classId);
      const known = audience.schoolWide
        ? classes.some((c) => c.subjects.some((s) => s.id === subjectId))
        : classIds.every((id) => byClass.get(id)!.subjects.some((s) => s.id === subjectId));
      if (!known) throw invalid('subjectId', 'That subject isn’t taught in the chosen classes');
    }
    return targets;
  }

  function view(r: ResourceRow, manage: Reach, forParent = false): LibraryResource {
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      kind: r.kind as LibraryResource['kind'],
      category: r.category as LibraryResource['category'],
      subjectId: r.subjectId,
      subjectName: r.subject?.name ?? null,
      schoolWide: r.schoolWide,
      targets: r.targets.map((t) => ({
        classId: t.classId,
        sectionId: t.sectionId,
        label: t.section
          ? `${classLabel(t.schoolClass.name, t.schoolClass.stream)}-${t.section.name}`
          : classLabel(t.schoolClass.name, t.schoolClass.stream),
      })),
      file:
        r.kind === 'file' && r.fileId
          ? {
              fileName: r.fileName!,
              mime: r.mime!,
              size: r.size!,
              viewUrl: ctx.files.link(r.fileId),
              downloadUrl: forParent && r.viewOnly ? null : ctx.files.link(r.fileId, true),
            }
          : null,
      url: r.url,
      viewOnly: r.viewOnly,
      status: r.status as LibraryResource['status'],
      publishedAt: r.publishedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
      canManage: !forParent && mayManage(manage, r),
    };
  }

  /** Loads a resource the user may manage, or 404 (can't see it) / 403. */
  async function loadForManage(who: Principal, id: string) {
    const r = await libraryRepo.find(db, id);
    if (!r) throw errors.notFound('Resource');
    const rc = await reach(who, r.academicYearId);
    if (!mayManage(rc, r)) {
      if (r.status !== 'published') throw errors.notFound('Resource');
      throw errors.forbidden(`${P.manage} (own subject or own class)`);
    }
    return { r, rc };
  }

  async function storeFile(
    tx: Tx,
    file: { fileName: string; data: string },
    ownerId: string,
    actorId: string | null,
  ) {
    return ctx.files.store(tx, {
      data: Buffer.from(file.data, 'base64'),
      fileName: file.fileName,
      kind: 'document',
      maxBytes: LIBRARY_MAX_BYTES,
      ownerType: 'library_resource',
      ownerId,
      actorId,
    });
  }

  async function audit(
    tx: Tx,
    meta: AuditRequestMeta,
    action: string,
    id: string,
    before: ResourceRow | null,
    after: object | null,
  ) {
    await ctx.audit.record(tx, meta, {
      action: `library.resource.${action}`,
      entity: 'library_resource',
      entityId: id,
      ...(before ? { before: auditShape(before) } : {}),
      ...(after ? { after } : {}),
    });
  }

  return {
    async options(who: Principal): Promise<LibraryOptions> {
      // No year set up yet: nothing to choose (not an error; the page shows its empty state).
      const year = await academicYearOn(db, todayIst());
      if (!year)
        return { yearId: null, canAddAnywhere: scopeFor(who, P.manage) === 'all', classes: [] };
      const [r, classes] = await Promise.all([reach(who, year.id), listYearClasses(db, year.id)]);
      return {
        yearId: year.id,
        canAddAnywhere: r === null,
        classes: classes.map((c) => ({
          id: c.id,
          label: c.label,
          subjects: c.subjects.map((s) => ({ id: s.id, name: s.name })),
          sections: c.sections.map((s) => ({
            id: s.id,
            name: s.name,
            anySubject: r === null || r.classSecs.has(s.id),
            subjectIds:
              r === null
                ? c.subjects.map((x) => x.id)
                : c.subjects.filter((x) => r.pairs.has(`${s.id}:${x.id}`)).map((x) => x.id),
          })),
        })),
      };
    },

    async list(who: Principal, q: z.output<typeof LibraryResourceListQuerySchema>) {
      const year = await academicYearOn(db, todayIst());
      if (!year) return { data: [] };
      const [rows, r] = await Promise.all([libraryRepo.list(db, year.id, q), reach(who, year.id)]);
      return {
        data: rows
          .filter((x) => x.status === 'published' || mayManage(r, x))
          .map((x) => view(x, r)),
      };
    },

    async get(who: Principal, id: string): Promise<LibraryResource> {
      const x = await libraryRepo.find(db, id);
      if (!x) throw errors.notFound('Resource');
      const r = await reach(who, x.academicYearId);
      if (x.status !== 'published' && !mayManage(r, x)) throw errors.notFound('Resource');
      return view(x, r);
    },

    async create(
      who: Principal,
      body: z.output<typeof LibraryResourceCreateSchema>,
      meta: AuditRequestMeta,
    ): Promise<LibraryResource> {
      const year = await currentYear();
      const subjectId = body.subjectId ?? null;
      const targets = await resolve(who, year.id, body.audience, subjectId);
      const id = uuidv7();
      const created = await db.$transaction(async (tx) => {
        const f = body.file ? await storeFile(tx, body.file, id, meta.actorId) : null;
        const base = await libraryRepo.create(tx, {
          id,
          academicYearId: year.id,
          title: body.title,
          description: body.description ?? null,
          category: body.category,
          subjectId,
          schoolWide: body.audience.schoolWide,
          viewOnly: body.viewOnly,
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
          ...(f
            ? { kind: 'file', fileId: f.id, fileName: f.originalName, mime: f.mime, size: f.size }
            : { kind: 'link', url: body.url! }),
        });
        await libraryRepo.setTargets(tx, base.id, targets);
        const r = (await libraryRepo.find(tx, base.id))!;
        await audit(tx, meta, 'create', r.id, null, {
          ...auditShape(r),
          ...(r.fileId ? { size: r.size } : {}),
        });
        return r;
      });
      return view(created, await reach(who, year.id));
    },

    async update(
      who: Principal,
      id: string,
      body: z.output<typeof LibraryResourceUpdateSchema>,
      meta: AuditRequestMeta,
    ): Promise<LibraryResource> {
      const { r: before } = await loadForManage(who, id);
      if (body.url !== undefined && before.kind !== 'link')
        throw invalid('url', 'This resource is a file. Replace the file instead.');
      const subjectId = body.subjectId !== undefined ? body.subjectId : before.subjectId;
      const audience: Audience = body.audience ?? {
        schoolWide: before.schoolWide,
        classIds: before.targets.filter((t) => !t.sectionId).map((t) => t.classId),
        sectionIds: before.targets.filter((t) => t.sectionId).map((t) => t.sectionId!),
      };
      // Re-check the audience whenever it or the subject changes (a teacher's reach depends on both).
      const targets =
        body.audience !== undefined || body.subjectId !== undefined
          ? await resolve(who, before.academicYearId, audience, subjectId)
          : null;
      const after = await db.$transaction(async (tx) => {
        await libraryRepo.update(tx, id, {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.category !== undefined ? { category: body.category } : {}),
          ...(body.viewOnly !== undefined ? { viewOnly: body.viewOnly } : {}),
          ...(body.url !== undefined ? { url: body.url } : {}),
          subjectId,
          schoolWide: audience.schoolWide,
          updatedBy: meta.actorId,
        });
        if (targets) await libraryRepo.setTargets(tx, id, targets);
        const r = (await libraryRepo.find(tx, id))!;
        await audit(tx, meta, 'update', id, before, {
          ...auditShape(r),
          descriptionChanged: body.description !== undefined,
        });
        return r;
      });
      return view(after, await reach(who, after.academicYearId));
    },

    async replaceFile(
      who: Principal,
      id: string,
      file: { fileName: string; data: string },
      meta: AuditRequestMeta,
    ): Promise<LibraryResource> {
      const { r: before } = await loadForManage(who, id);
      if (before.kind !== 'file') throw invalid('file', 'This resource is a link.');
      const after = await db.$transaction(async (tx) => {
        const f = await storeFile(tx, file, id, meta.actorId);
        const r = await libraryRepo.update(tx, id, {
          fileId: f.id,
          fileName: f.originalName,
          mime: f.mime,
          size: f.size,
          updatedBy: meta.actorId,
        });
        if (before.fileId) await ctx.files.remove(tx, before.fileId);
        await audit(tx, meta, 'file_replace', id, null, {
          size: f.size,
          sha256: f.sha256,
          previousSize: before.size,
        });
        return r;
      });
      return view(after, await reach(who, after.academicYearId));
    },

    async setStatus(
      who: Principal,
      id: string,
      to: 'published' | 'archived',
      meta: AuditRequestMeta,
    ): Promise<LibraryResource> {
      const { r: before } = await loadForManage(who, id);
      if (to === 'published' && before.status === 'published') return view(before, null);
      if (to === 'archived' && before.status !== 'published')
        throw errors.conflict('Only published material can be archived.');
      const after = await db.$transaction(async (tx) => {
        const r = await libraryRepo.update(tx, id, {
          status: to,
          ...(to === 'published' && !before.publishedAt ? { publishedAt: new Date() } : {}),
          updatedBy: meta.actorId,
        });
        await audit(tx, meta, to === 'published' ? 'publish' : 'archive', id, before, {
          status: to,
        });
        return r;
      });
      return view(after, await reach(who, after.academicYearId));
    },

    async remove(who: Principal, id: string, meta: AuditRequestMeta) {
      const { r: before } = await loadForManage(who, id);
      if (before.status !== 'draft')
        throw errors.conflict('Only drafts can be deleted. Archive published material instead.');
      await db.$transaction(async (tx) => {
        await libraryRepo.remove(tx, id);
        if (before.fileId) await ctx.files.remove(tx, before.fileId);
        await audit(tx, meta, 'delete', id, before, null);
      });
    },

    async child(who: Principal, studentId: string): Promise<ChildLibrary> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const p = (await placements(db, [studentId])).get(studentId);
      if (!p?.sectionId || !p.yearId) return { data: [] };
      const place = await getSectionPlacement(db, p.sectionId);
      if (!place) return { data: [] };
      const rows = await libraryRepo.forChild(db, p.yearId, place.classId, p.sectionId);
      return { data: rows.map((x) => view(x, null, true)) };
    },
  };
}
