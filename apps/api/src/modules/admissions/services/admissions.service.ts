import type { z } from 'zod';
import {
  ADMISSION_MOVES,
  ADMISSION_STAGES,
  ADMISSION_STAGE_LABEL,
  applicationNo,
  canMove,
  classLabel,
  todayIst,
  type AdmissionOptions,
  type AdmissionStage,
  type Application,
  type ApplicationCreateSchema,
  type ApplicationList,
  type ApplicationListQuerySchema,
  type ApplicationMoveSchema,
  type ApplicationUpdateSchema,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import {
  admissionsRepo,
  fromDbDate,
  toDbDate,
  type ApplicationRow,
} from '../repo/admissions.repo.js';

type Create = z.output<typeof ApplicationCreateSchema>;
type Update = z.output<typeof ApplicationUpdateSchema>;
type Move = z.output<typeof ApplicationMoveSchema>;
type ListQuery = z.output<typeof ApplicationListQuerySchema>;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/** What the audit log keeps: never the child's or parent's name, number or email. */
const auditOf = (a: {
  seq: number;
  yearId: string;
  classId: string;
  stage: string;
  source: string;
}) => ({
  number: applicationNo(a.seq),
  yearId: a.yearId,
  classId: a.classId,
  stage: a.stage,
  source: a.source,
});

export function admissionsService(ctx: PlatformContext) {
  /** Years from the current one on (by start date), each with its classes. */
  async function openYears() {
    const years = await listAcademicYears(ctx.db);
    const withDates = await Promise.all(years.map((y) => getAcademicYear(ctx.db, y.id)));
    const current = withDates.find((y) => y?.isCurrent);
    const today = todayIst();
    const from = current?.startDate ?? today;
    return withDates
      .filter((y): y is NonNullable<typeof y> => !!y && (y.isCurrent || y.startDate >= from))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }

  async function view(rows: ApplicationRow[]): Promise<Application[]> {
    const names = await admissionsRepo.names(
      ctx.db,
      rows.flatMap((r) => (r.stageChangedBy ? [r.stageChangedBy] : [])),
    );
    return rows.map((r) => {
      const stage = r.stage as AdmissionStage;
      return {
        id: r.id,
        number: applicationNo(r.seq),
        yearId: r.yearId,
        classId: r.classId,
        classLabel: classLabel(r.schoolClass.name, r.schoolClass.stream),
        stage,
        source: r.source as Application['source'],
        firstName: r.firstName,
        lastName: r.lastName,
        dob: r.dob ? fromDbDate(r.dob) : null,
        gender: (r.gender as Application['gender']) ?? null,
        previousSchool: r.previousSchool,
        guardianName: r.guardianName,
        guardianRelation: r.guardianRelation as Application['guardianRelation'],
        guardianPhone: r.guardianPhone,
        guardianEmail: r.guardianEmail,
        note: r.note,
        stageNote: r.stageNote,
        stageChangedAt: r.stageChangedAt.toISOString(),
        stageChangedBy: r.stageChangedBy ? (names.get(r.stageChangedBy) ?? null) : null,
        moves: [...ADMISSION_MOVES[stage]],
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  /** The class must belong to the application's year. */
  async function checkClass(yearId: string, classId: string) {
    const classes = await listYearClasses(ctx.db, yearId);
    if (!classes.some((c) => c.id === classId))
      throw invalid('classId', 'Choose a class of this year');
  }

  async function one(id: string) {
    const row = await admissionsRepo.find(ctx.db, id);
    if (!row) throw errors.notFound('Application');
    return (await view([row]))[0]!;
  }

  return {
    async options(): Promise<AdmissionOptions> {
      const years = await openYears();
      return {
        years: await Promise.all(
          years.map(async (y) => ({
            id: y.id,
            label: y.label,
            isCurrent: y.isCurrent,
            classes: (await listYearClasses(ctx.db, y.id)).map((c) => ({
              id: c.id,
              label: c.label,
            })),
          })),
        ),
      };
    },

    async list(q: ListQuery): Promise<ApplicationList> {
      const [rows, counts] = await Promise.all([
        admissionsRepo.list(ctx.db, q),
        admissionsRepo.counts(ctx.db, q.yearId, q.classId),
      ]);
      const per = Object.fromEntries(
        ADMISSION_STAGES.map((s) => [s, counts.get(s) ?? 0]),
      ) as Record<AdmissionStage, number>;
      return {
        data: await view(rows),
        counts: { all: Object.values(per).reduce((a, b) => a + b, 0), ...per },
      };
    },

    get: one,

    async create(body: Create, meta: AuditRequestMeta): Promise<Application> {
      const years = await openYears();
      if (!years.some((y) => y.id === body.yearId))
        throw invalid('yearId', 'Choose this year or a later one');
      await checkClass(body.yearId, body.classId);
      const row = await ctx.db.$transaction(async (tx) => {
        const seq = await admissionsRepo.nextSeq(tx, body.yearId);
        const a = await admissionsRepo.create(tx, {
          yearId: body.yearId,
          classId: body.classId,
          seq,
          stage: body.stage,
          source: body.source,
          firstName: body.firstName,
          lastName: body.lastName ?? null,
          dob: body.dob ? toDbDate(body.dob) : null,
          gender: body.gender ?? null,
          previousSchool: body.previousSchool ?? null,
          guardianName: body.guardianName,
          guardianRelation: body.guardianRelation,
          guardianPhone: body.guardianPhone,
          guardianEmail: body.guardianEmail ?? null,
          note: body.note ?? null,
          stageChangedBy: meta.actorId,
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'admissions.application.create',
          entity: 'admission_application',
          entityId: a.id,
          after: auditOf(a),
        });
        return a;
      });
      return (await view([row]))[0]!;
    },

    async update(id: string, body: Update, meta: AuditRequestMeta): Promise<Application> {
      const before = await admissionsRepo.find(ctx.db, id);
      if (!before) throw errors.notFound('Application');
      if (body.classId && body.classId !== before.classId)
        await checkClass(before.yearId, body.classId);
      await ctx.db.$transaction(async (tx) => {
        await admissionsRepo.lock(tx, id);
        const data: Record<string, unknown> = { updatedBy: meta.actorId };
        for (const [k, v] of Object.entries(body)) {
          if (v === undefined) continue;
          data[k] = k === 'dob' ? (v ? toDbDate(v as string) : null) : v;
        }
        const after = await admissionsRepo.update(tx, id, data);
        await ctx.audit.record(tx, meta, {
          action: 'admissions.application.update',
          entity: 'admission_application',
          entityId: id,
          before: auditOf(before),
          // Which details changed, never their values.
          after: {
            ...auditOf(after),
            changed: Object.keys(body)
              .filter((k) => k in data)
              .sort(),
          },
        });
      });
      return one(id);
    },

    async move(id: string, body: Move, meta: AuditRequestMeta): Promise<Application> {
      await ctx.db.$transaction(async (tx) => {
        const [locked] = await admissionsRepo.lock(tx, id);
        if (!locked) throw errors.notFound('Application');
        const from = locked.stage as AdmissionStage;
        if (!canMove(from, body.stage))
          throw errors.conflict(
            `An application at ${ADMISSION_STAGE_LABEL[from]} can't move to ${ADMISSION_STAGE_LABEL[body.stage]}.`,
          );
        if (body.stage === 'applied' && (from === 'rejected' || from === 'withdrawn') && !body.note)
          throw invalid('note', 'Say why it is reopened');
        const after = await admissionsRepo.update(tx, id, {
          stage: body.stage,
          stageNote: body.note ?? null,
          stageChangedAt: new Date(),
          stageChangedBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'admissions.application.move',
          entity: 'admission_application',
          entityId: id,
          before: { stage: from },
          // The note can name people: it stays on the application, not in the audit log.
          after: { ...auditOf(after), withNote: !!body.note },
        });
      });
      return one(id);
    },
  };
}
