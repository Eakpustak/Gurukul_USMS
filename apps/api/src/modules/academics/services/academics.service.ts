import {
  classLabel,
  defaultSortOrder,
  type ClassCreateSchema,
  type ClassList,
  type ClassPatchSchema,
  type QuickSetupSchema,
  type SchoolClass,
  type SectionCreateSchema,
  type SectionPatchSchema,
  type Stream,
  type Subject,
  type SubjectKind,
  type SubjectCreateSchema,
  type SubjectPatchSchema,
  type ClassSubjectsPutSchema,
  type RolloverSchema,
  type StarterApplySchema,
  BOARD_STARTERS,
  starterFor,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear, resolveAcademicYear } from '../../core-settings/index.js';
import { academicsRepo } from '../repo/academics.repo.js';

type ClassRow = NonNullable<Awaited<ReturnType<typeof academicsRepo.findClass>>>;

const toClass = (r: ClassRow): SchoolClass => ({
  id: r.id,
  name: r.name,
  stream: r.stream as Stream | null,
  label: classLabel(r.name, r.stream),
  sortOrder: r.sortOrder,
  sections: r.sections,
  subjects: r.subjects
    .map((cs) => ({
      ...cs.subject,
      kind: cs.subject.kind as SubjectKind,
      isOptional: cs.isOptional,
    }))
    // Scholastic first, then co-scholastic; alphabetical inside each.
    .sort((a, b) => b.kind.localeCompare(a.kind) || a.name.localeCompare(b.name)),
});

/** "class 8" → "8", collapse spaces. Pre-primary names keep their case ("LKG"). */
const cleanName = (name: string) =>
  name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^class\s+/i, '');
const cleanSection = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase();

/** Enrollments reference sections with ON DELETE RESTRICT → Prisma P2003. */
const isFkViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'P2003';

export function academicsService(ctx: PlatformContext) {
  const changed = (yearId: string) => ctx.sse.broadcast('academics.changed', { yearId });

  const yearOrFail = async (yearId?: string) => {
    const year = await resolveAcademicYear(ctx.db, yearId);
    if (year) return year;
    if (yearId) throw errors.notFound('Academic year');
    throw new AppError(
      'CONFLICT',
      409,
      'Set the current academic year in Settings before adding classes.',
    );
  };

  const classOrFail = async (id: string) => {
    const c = await academicsRepo.findClass(ctx.db, id);
    if (!c) throw errors.notFound('Class');
    return c;
  };

  const assertFreeClass = async (
    yearId: string,
    name: string,
    stream: string | null,
    exceptId?: string,
  ) => {
    const clash = await academicsRepo.findClassByKey(ctx.db, yearId, name, stream);
    if (clash && clash.id !== exceptId) {
      throw errors.conflict(`${classLabel(name, stream)} already exists this year.`);
    }
  };

  return {
    async list(yearId?: string): Promise<ClassList> {
      const year = await resolveAcademicYear(ctx.db, yearId);
      if (!year) {
        if (yearId) throw errors.notFound('Academic year');
        return { year: null, data: [] };
      }
      return { year, data: (await academicsRepo.listClasses(ctx.db, year.id)).map(toClass) };
    },

    async createClass(body: z.output<typeof ClassCreateSchema>, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      const name = cleanName(body.name);
      await assertFreeClass(year.id, name, body.stream);
      const created = await ctx.db.$transaction(async (tx) => {
        const row = toClass(
          await academicsRepo.createClass(
            tx,
            {
              academicYearId: year.id,
              name,
              stream: body.stream,
              sortOrder: body.sortOrder ?? defaultSortOrder(name),
            },
            meta.actorId,
          ),
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.class.create',
          entity: 'class',
          entityId: row.id,
          after: { year: year.label, label: row.label },
        });
        return row;
      });
      changed(year.id);
      return created;
    },

    async updateClass(
      id: string,
      patch: z.output<typeof ClassPatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const existing = await classOrFail(id);
      const name = patch.name !== undefined ? cleanName(patch.name) : existing.name;
      const stream = patch.stream !== undefined ? patch.stream : existing.stream;
      if (name !== existing.name || stream !== existing.stream) {
        await assertFreeClass(existing.academicYearId, name, stream, id);
      }
      const updated = await ctx.db.$transaction(async (tx) => {
        const row = toClass(
          await academicsRepo.updateClass(
            tx,
            id,
            { name, stream, sortOrder: patch.sortOrder },
            meta.actorId,
          ),
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.class.update',
          entity: 'class',
          entityId: id,
          before: {
            label: classLabel(existing.name, existing.stream),
            sortOrder: existing.sortOrder,
          },
          after: { label: row.label, sortOrder: row.sortOrder },
        });
        return row;
      });
      changed(existing.academicYearId);
      return updated;
    },

    /** Removes the class and its sections. (Blocked once students are enrolled — students module.) */
    async deleteClass(id: string, meta: AuditRequestMeta) {
      const existing = await classOrFail(id);
      await ctx.db
        .$transaction(async (tx) => {
          await academicsRepo.deleteClass(tx, id);
          await ctx.audit.record(tx, meta, {
            action: 'academics.class.delete',
            entity: 'class',
            entityId: id,
            before: toClass(existing),
          });
        })
        .catch((e: unknown) => {
          if (isFkViolation(e)) {
            throw errors.conflict(
              `${classLabel(existing.name, existing.stream)} has students enrolled. Move them to another class first.`,
            );
          }
          throw e;
        });
      changed(existing.academicYearId);
    },

    /**
     * Creates the classes that don't exist yet. Each class gets its own sections (or the shared
     * default), so schools with 1 section in Nursery and 4 in Class 9 set it up in one go.
     * Idempotent: existing classes are skipped untouched.
     */
    async quickSetup(body: z.output<typeof QuickSetupSchema>, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      const tidy = (list: string[]) => [...new Set(list.map(cleanSection).filter(Boolean))];
      const fallback = tidy(body.sections);
      const wanted = new Map(
        body.classes.map((c) => {
          const name = cleanName(c.name);
          return [
            `${name.toLowerCase()}|${c.stream ?? ''}`,
            { name, stream: c.stream, sections: c.sections ? tidy(c.sections) : fallback },
          ];
        }),
      );
      const created: string[] = [];
      let sectionCount = 0;
      let skipped = 0;
      await ctx.db.$transaction(async (tx) => {
        for (const c of wanted.values()) {
          if (await academicsRepo.findClassByKey(tx, year.id, c.name, c.stream)) {
            skipped++;
            continue;
          }
          const row = await academicsRepo.createClass(
            tx,
            {
              academicYearId: year.id,
              name: c.name,
              stream: c.stream,
              sortOrder: defaultSortOrder(c.name),
            },
            meta.actorId,
          );
          if (c.sections.length) {
            await academicsRepo.createSections(tx, row.id, c.sections, meta.actorId);
            sectionCount += c.sections.length;
          }
          created.push(classLabel(c.name, c.stream));
        }
        if (created.length) {
          await ctx.audit.record(tx, meta, {
            action: 'academics.class.quick_setup',
            entity: 'class',
            after: { year: year.label, classes: created, sections: sectionCount },
          });
          await ctx.events.publish(tx, 'academics.classes.created', {
            yearId: year.id,
            count: created.length,
          });
        }
      });
      if (created.length) changed(year.id);
      return { created: created.length, skipped };
    },

    async addSection(
      classId: string,
      body: z.output<typeof SectionCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const cls = await classOrFail(classId);
      const name = cleanSection(body.name);
      if (await academicsRepo.findSectionByName(ctx.db, classId, name)) {
        throw errors.conflict(`${classLabel(cls.name, cls.stream)} already has section ${name}.`);
      }
      const section = await ctx.db.$transaction(async (tx) => {
        const s = await academicsRepo.createSection(
          tx,
          { classId, name, capacity: body.capacity },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.section.create',
          entity: 'section',
          entityId: s.id,
          after: { label: `${classLabel(cls.name, cls.stream)}-${name}`, capacity: s.capacity },
        });
        return { id: s.id, name: s.name, capacity: s.capacity };
      });
      changed(cls.academicYearId);
      return section;
    },

    async updateSection(
      id: string,
      patch: z.output<typeof SectionPatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const existing = await academicsRepo.findSection(ctx.db, id);
      if (!existing) throw errors.notFound('Section');
      const cls = await classOrFail(existing.classId);
      const name = patch.name !== undefined ? cleanSection(patch.name) : existing.name;
      if (name !== existing.name) {
        const clash = await academicsRepo.findSectionByName(ctx.db, existing.classId, name);
        if (clash && clash.id !== id) {
          throw errors.conflict(`${classLabel(cls.name, cls.stream)} already has section ${name}.`);
        }
      }
      const section = await ctx.db.$transaction(async (tx) => {
        const s = await academicsRepo.updateSection(
          tx,
          id,
          { name, capacity: patch.capacity },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.section.update',
          entity: 'section',
          entityId: id,
          before: { name: existing.name, capacity: existing.capacity },
          after: { name: s.name, capacity: s.capacity },
        });
        return { id: s.id, name: s.name, capacity: s.capacity };
      });
      changed(cls.academicYearId);
      return section;
    },

    async deleteSection(id: string, meta: AuditRequestMeta) {
      const existing = await academicsRepo.findSection(ctx.db, id);
      if (!existing) throw errors.notFound('Section');
      const cls = await classOrFail(existing.classId);
      await ctx.db
        .$transaction(async (tx) => {
          await academicsRepo.deleteSection(tx, id);
          await ctx.audit.record(tx, meta, {
            action: 'academics.section.delete',
            entity: 'section',
            entityId: id,
            before: { label: `${classLabel(cls.name, cls.stream)}-${existing.name}` },
          });
        })
        .catch((e: unknown) => {
          if (isFkViolation(e)) {
            throw errors.conflict(
              `Section ${classLabel(cls.name, cls.stream)}-${existing.name} has students enrolled. Move them first.`,
            );
          }
          throw e;
        });
      changed(cls.academicYearId);
    },

    /* ------------------------------------------------------------ subjects */

    async listSubjects(yearId?: string): Promise<Subject[]> {
      const year = await resolveAcademicYear(ctx.db, yearId);
      if (!year && yearId) throw errors.notFound('Academic year');
      if (!year) {
        return (await academicsRepo.listSubjectsPlain(ctx.db)).map((x) => ({
          id: x.id,
          code: x.code,
          name: x.name,
          kind: x.kind as SubjectKind,
          classCount: 0,
        }));
      }
      return (await academicsRepo.listSubjects(ctx.db, year.id)).map((x) => ({
        id: x.id,
        code: x.code,
        name: x.name,
        kind: x.kind as SubjectKind,
        classCount: x._count.classes,
      }));
    },

    async createSubject(body: z.output<typeof SubjectCreateSchema>, meta: AuditRequestMeta) {
      const name = body.name.replace(/\s+/g, ' ');
      const clash = await academicsRepo.findSubjectClash(ctx.db, body.code, name);
      if (clash) {
        throw errors.conflict(
          clash.code === body.code
            ? `Code ${body.code} is already used by ${clash.name}.`
            : `${clash.name} already exists (code ${clash.code}).`,
        );
      }
      return ctx.db.$transaction(async (tx) => {
        const x = await academicsRepo.createSubject(
          tx,
          { code: body.code, name, kind: body.kind },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.subject.create',
          entity: 'subject',
          entityId: x.id,
          after: { code: x.code, name: x.name, kind: x.kind },
        });
        return { id: x.id, code: x.code, name: x.name, kind: x.kind as SubjectKind, classCount: 0 };
      });
    },

    async updateSubject(
      id: string,
      patch: z.output<typeof SubjectPatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const existing = await academicsRepo.findSubject(ctx.db, id);
      if (!existing) throw errors.notFound('Subject');
      const code = patch.code ?? existing.code;
      const name = patch.name ? patch.name.replace(/\s+/g, ' ') : existing.name;
      const clash = await academicsRepo.findSubjectClash(ctx.db, code, name);
      if (clash && clash.id !== id) {
        throw errors.conflict(
          clash.code === code
            ? `Code ${code} is already used by ${clash.name}.`
            : `${clash.name} already exists (code ${clash.code}).`,
        );
      }
      const result = await ctx.db.$transaction(async (tx) => {
        const x = await academicsRepo.updateSubject(
          tx,
          id,
          { code, name, kind: patch.kind },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'academics.subject.update',
          entity: 'subject',
          entityId: id,
          before: { code: existing.code, name: existing.name, kind: existing.kind },
          after: { code: x.code, name: x.name, kind: x.kind },
        });
        return x;
      });
      ctx.sse.broadcast('academics.changed', {});
      const year = await resolveAcademicYear(ctx.db);
      const row = year
        ? (await academicsRepo.listSubjects(ctx.db, year.id)).find((x) => x.id === result.id)
        : undefined;
      return {
        id: result.id,
        code: result.code,
        name: result.name,
        kind: result.kind as SubjectKind,
        classCount: row?._count.classes ?? 0,
      };
    },

    /** Removes the subject and its class links. (Exams/timetable will block this later.) */
    async deleteSubject(id: string, meta: AuditRequestMeta) {
      const existing = await academicsRepo.findSubject(ctx.db, id);
      if (!existing) throw errors.notFound('Subject');
      await ctx.db.$transaction(async (tx) => {
        await academicsRepo.deleteSubject(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'academics.subject.delete',
          entity: 'subject',
          entityId: id,
          before: { code: existing.code, name: existing.name, kind: existing.kind },
        });
      });
      ctx.sse.broadcast('academics.changed', {});
    },

    /** Replaces the subjects a class takes. */
    async setClassSubjects(
      classId: string,
      body: z.output<typeof ClassSubjectsPutSchema>,
      meta: AuditRequestMeta,
    ) {
      const cls = await classOrFail(classId);
      const links = [...new Map(body.subjects.map((l) => [l.subjectId, l])).values()];
      const ids = links.map((l) => l.subjectId);
      const known = new Set((await academicsRepo.existingSubjectIds(ctx.db, ids)).map((x) => x.id));
      const unknown = ids.filter((i) => !known.has(i));
      if (unknown.length) {
        throw new AppError('VALIDATION_ERROR', 400, 'Some subjects no longer exist.', {
          errors: unknown.map((i) => ({ path: 'subjects', message: `Unknown subject ${i}` })),
        });
      }
      const before = toClass(cls).subjects.map((x) => x.code);
      const updated = await ctx.db.$transaction(async (tx) => {
        await academicsRepo.replaceClassSubjects(tx, classId, links);
        const row = toClass((await academicsRepo.findClass(tx, classId))!);
        await ctx.audit.record(tx, meta, {
          action: 'academics.class.subjects',
          entity: 'class',
          entityId: classId,
          before: { label: row.label, subjects: before },
          after: {
            label: row.label,
            subjects: row.subjects.map((x) => (x.isOptional ? `${x.code} (optional)` : x.code)),
          },
        });
        return row;
      });
      changed(cls.academicYearId);
      return updated;
    },

    /**
     * Adds a board's starter subjects to the catalog (reusing ones with the same code or name)
     * and links them to this year's classes by stage and stream. Never removes anything.
     */
    async applyStarter(body: z.output<typeof StarterApplySchema>, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      const classes = await academicsRepo.listClasses(ctx.db, year.id);
      if (!classes.length) {
        throw new AppError(
          'CONFLICT',
          409,
          `Add classes to ${year.label} first, then apply subjects.`,
        );
      }
      const starter = BOARD_STARTERS[body.board];
      let subjectsCreated = 0;
      let subjectsReused = 0;
      let links = 0;
      await ctx.db.$transaction(async (tx) => {
        const idByCode = new Map<string, string>();
        for (const st of starter) {
          const found = await academicsRepo.findSubjectClash(tx, st.code, st.name);
          if (found) {
            idByCode.set(st.code, found.id);
            subjectsReused++;
          } else {
            const x = await academicsRepo.createSubject(
              tx,
              { code: st.code, name: st.name, kind: st.kind },
              meta.actorId,
            );
            idByCode.set(st.code, x.id);
            subjectsCreated++;
          }
        }
        const rows = classes.flatMap((c) =>
          starterFor(body.board, { sortOrder: c.sortOrder, stream: c.stream as Stream | null }).map(
            (l) => ({ classId: c.id, subjectId: idByCode.get(l.code)!, isOptional: l.optional }),
          ),
        );
        links = (await academicsRepo.linkSubjects(tx, rows)).count;
        await ctx.audit.record(tx, meta, {
          action: 'academics.subject.starter',
          entity: 'subject',
          after: { board: body.board, year: year.label, subjectsCreated, subjectsReused, links },
        });
      });
      changed(year.id);
      return { subjectsCreated, subjectsReused, links };
    },

    /* ------------------------------------------------------------ rollover */

    /**
     * Copies a year's classes (with sections, seats and subject links) into a later year.
     * Classes that already exist in the target year are left untouched. Students are not moved:
     * that's promotion, in the students module.
     */
    async rollover(body: z.output<typeof RolloverSchema>, meta: AuditRequestMeta) {
      const from = body.fromYearId
        ? await getAcademicYear(ctx.db, body.fromYearId)
        : await resolveAcademicYear(ctx.db).then((y) => (y ? getAcademicYear(ctx.db, y.id) : null));
      const to = await getAcademicYear(ctx.db, body.toYearId);
      if (!from) throw errors.conflict('Set the current academic year first.');
      if (!to) throw errors.notFound('Academic year');
      if (to.startDate <= from.startDate) {
        throw errors.conflict(`Copy forward only: ${to.label} starts before ${from.label}.`);
      }
      const source = await academicsRepo.listClasses(ctx.db, from.id);
      if (!source.length) throw errors.conflict(`${from.label} has no classes to copy.`);

      const result = { classesCreated: 0, classesSkipped: 0, sectionsCreated: 0, subjectLinks: 0 };
      await ctx.db.$transaction(
        async (tx) => {
          for (const c of source) {
            if (await academicsRepo.findClassByKey(tx, to.id, c.name, c.stream)) {
              result.classesSkipped++;
              continue;
            }
            const copy = await academicsRepo.createClass(
              tx,
              { academicYearId: to.id, name: c.name, stream: c.stream, sortOrder: c.sortOrder },
              meta.actorId,
            );
            result.classesCreated++;
            for (const sec of c.sections) {
              await academicsRepo.createSection(
                tx,
                { classId: copy.id, name: sec.name, capacity: sec.capacity },
                meta.actorId,
              );
              result.sectionsCreated++;
            }
            if (c.subjects.length) {
              result.subjectLinks += (
                await academicsRepo.linkSubjects(
                  tx,
                  c.subjects.map((x) => ({
                    classId: copy.id,
                    subjectId: x.subject.id,
                    isOptional: x.isOptional,
                  })),
                )
              ).count;
            }
          }
          await ctx.audit.record(tx, meta, {
            action: 'academics.class.rollover',
            entity: 'class',
            after: { from: from.label, to: to.label, ...result },
          });
        },
        { timeout: 60_000 },
      );
      changed(to.id);
      return result;
    },
  };
}
