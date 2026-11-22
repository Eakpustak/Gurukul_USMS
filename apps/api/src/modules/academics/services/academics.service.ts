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
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { resolveAcademicYear } from '../../core-settings/index.js';
import { academicsRepo } from '../repo/academics.repo.js';

type ClassRow = NonNullable<Awaited<ReturnType<typeof academicsRepo.findClass>>>;

const toClass = (r: ClassRow): SchoolClass => ({
  id: r.id,
  name: r.name,
  stream: r.stream as Stream | null,
  label: classLabel(r.name, r.stream),
  sortOrder: r.sortOrder,
  sections: r.sections,
});

/** "class 8" → "8", collapse spaces. Pre-primary names keep their case ("LKG"). */
const cleanName = (name: string) =>
  name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^class\s+/i, '');
const cleanSection = (name: string) => name.trim().replace(/\s+/g, ' ').toUpperCase();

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
      await ctx.db.$transaction(async (tx) => {
        await academicsRepo.deleteClass(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'academics.class.delete',
          entity: 'class',
          entityId: id,
          before: toClass(existing),
        });
      });
      changed(existing.academicYearId);
    },

    /** Creates the classes that don't exist yet, each with the given sections. Idempotent. */
    async quickSetup(body: z.output<typeof QuickSetupSchema>, meta: AuditRequestMeta) {
      const year = await yearOrFail(body.yearId);
      const sections = [...new Set(body.sections.map(cleanSection).filter(Boolean))];
      const wanted = new Map(
        body.classes.map((c) => {
          const name = cleanName(c.name);
          return [`${name.toLowerCase()}|${c.stream ?? ''}`, { name, stream: c.stream }];
        }),
      );
      const created: string[] = [];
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
          if (sections.length)
            await academicsRepo.createSections(tx, row.id, sections, meta.actorId);
          created.push(classLabel(c.name, c.stream));
        }
        if (created.length) {
          await ctx.audit.record(tx, meta, {
            action: 'academics.class.quick_setup',
            entity: 'class',
            after: { year: year.label, classes: created, sections },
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
      await ctx.db.$transaction(async (tx) => {
        await academicsRepo.deleteSection(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'academics.section.delete',
          entity: 'section',
          entityId: id,
          before: { label: `${classLabel(cls.name, cls.stream)}-${existing.name}` },
        });
      });
      changed(cls.academicYearId);
    },
  };
}
