import type { z } from 'zod';
import {
  AdmissionSchema,
  STUDENTS_PERMISSIONS,
  ADMISSIONS_PERMISSIONS as P,
  ADMISSION_STAGES,
  ADMISSION_STAGE_LABEL,
  applicationNo,
  canMove,
  classLabel,
  movesFor,
  todayIst,
  type AdmissionOptions,
  type AdmissionStage,
  type Application,
  type ApplicationAdmitSchema,
  type ApplicationFormFeeSchema,
  FEES_PERMISSIONS,
  type ApplicationCreateSchema,
  type ApplicationList,
  type ApplicationListQuerySchema,
  type ApplicationMoveSchema,
  type ApplicationUpdateSchema,
  type Seats,
  type SeatsPutSchema,
} from '@usms/shared';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listYearClasses } from '../../academics/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { formFeeReceipts, takeFormFee } from '../../fees/index.js';
import { admitStudent } from '../../students/index.js';
import { markRte } from '../../rte/index.js';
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
type SeatsPut = z.output<typeof SeatsPutSchema>;
type Admit = z.output<typeof ApplicationAdmitSchema>;
type FormFee = z.output<typeof ApplicationFormFeeSchema>;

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

/** 409 with a reason the page can act on: the principal may offer beyond the seats. */
const seatsFull = (seats: number, taken: number, then: string, kind = '') =>
  new AppError(
    'CONFLICT',
    409,
    `All ${seats} ${kind}seats are taken${taken > seats ? ` (${taken} offered or admitted)` : ''}. ${then}`,
    { reason: 'seats_full', seats, taken },
  );
const admittedAlready = () =>
  errors.conflict('Already admitted: change the student’s profile instead.');
/** §13 (19): an erased application keeps its number, class and stage only, and stays as it is. */
const erasedAlready = () =>
  errors.conflict('Its details were erased a year after its admission year ended.');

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
    const years = [...new Set(rows.map((r) => r.yearId))];
    const receipts = ctx.registry.isEnabled('fees')
      ? await formFeeReceipts(
          ctx,
          rows.map((r) => r.id),
        )
      : new Map<string, Application['formFee']['receipt'] & object>();
    const [names, ...perYear] = await Promise.all([
      admissionsRepo.names(
        ctx.db,
        rows.flatMap((r) => (r.stageChangedBy ? [r.stageChangedBy] : [])),
      ),
      ...years.map((y) =>
        Promise.all([
          admissionsRepo.plans(ctx.db, y),
          admissionsRepo.byClass(ctx.db, y),
          admissionsRepo.rteTaken(ctx.db, y),
        ]),
      ),
    ]);
    const of = new Map(years.map((y, i) => [y, perYear[i]!]));
    return rows.map((r) => {
      const stage = r.stage as AdmissionStage;
      const [plans, counts, rteTaken] = of.get(r.yearId)!;
      const plan = plans.get(r.classId);
      return {
        id: r.id,
        number: applicationNo(r.seq),
        yearId: r.yearId,
        classId: r.classId,
        classLabel: classLabel(r.schoolClass.name, r.schoolClass.stream),
        stage,
        source: r.source as Application['source'],
        firstName: r.firstName,
        erasedAt: r.erasedAt?.toISOString() ?? null,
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
        rte: r.rte
          ? { ref: r.rteRef, allottedOn: r.rteAllottedOn ? fromDbDate(r.rteAllottedOn) : null }
          : null,
        stageChangedAt: r.stageChangedAt.toISOString(),
        stageChangedBy: r.stageChangedBy ? (names.get(r.stageChangedBy) ?? null) : null,
        moves: r.erasedAt ? [] : movesFor(stage, plan?.test ?? false),
        seats: {
          total: plan?.seats ?? null,
          offered: counts.get(r.classId)?.get('offered') ?? 0,
          admitted: counts.get(r.classId)?.get('admitted') ?? 0,
          rte:
            rteOn() && plan?.rteSeats != null
              ? { total: plan.rteSeats, taken: rteTaken.get(r.classId) ?? 0 }
              : null,
        },
        studentId: r.studentId,
        formFee: {
          amountPaise: plan?.formFeePaise ?? null,
          receipt: receipts.get(r.id) ?? null,
        },
        consent:
          r.consentText && r.consentedAt
            ? { text: r.consentText, at: r.consentedAt.toISOString() }
            : null,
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

  const rteOn = () => ctx.registry.isEnabled('rte');

  /**
   * The seats an offer of this application takes from, with how many are taken (locked). With
   * the RTE module on and RTE seats kept, RTE applications fill only those and others only the
   * rest (rte.md §13 (3)); otherwise all share the class's seats.
   */
  async function seatsFor(tx: Tx, yearId: string, classId: string, rte: boolean) {
    const plan = (await admissionsRepo.plans(tx, yearId)).get(classId);
    if (!rteOn() || plan?.rteSeats == null) {
      if (plan?.seats == null) return null;
      return {
        limit: plan.seats,
        taken: await admissionsRepo.takenLocked(tx, yearId, classId),
        kind: '',
      };
    }
    const limit = rte ? plan.rteSeats : plan.seats == null ? null : plan.seats - plan.rteSeats;
    if (limit == null) return null;
    return {
      limit,
      taken: await admissionsRepo.takenLocked(tx, yearId, classId, rte),
      kind: rte ? 'RTE ' : 'general ',
    };
  }

  /** RTE details on an application need the RTE module (rte.md §13 (3)). */
  function rteFields(body: {
    rte?: boolean;
    rteRef?: string | null;
    rteAllottedOn?: string | null;
  }) {
    if (body.rte === undefined && body.rteRef === undefined && body.rteAllottedOn === undefined)
      return {};
    if (body.rte && !rteOn())
      throw errors.conflict('Turn on RTE & scholarships to keep RTE seats.');
    if (body.rte === false) return { rte: false, rteRef: null, rteAllottedOn: null };
    return {
      ...(body.rte !== undefined ? { rte: body.rte } : {}),
      ...(body.rteRef !== undefined ? { rteRef: body.rteRef ?? null } : {}),
      ...(body.rteAllottedOn !== undefined
        ? { rteAllottedOn: body.rteAllottedOn ? toDbDate(body.rteAllottedOn) : null }
        : {}),
    };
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
              sections: c.sections,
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
      const rte = rteFields(body);
      if (!body.rte && (body.rteRef || body.rteAllottedOn))
        throw invalid('rte', 'Tick RTE seat to keep allotment details');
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
          ...rte,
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
      if (before.stage === 'admitted') throw admittedAlready();
      if (before.erasedAt) throw erasedAlready();
      if (body.classId && body.classId !== before.classId)
        await checkClass(before.yearId, body.classId);
      await ctx.db.$transaction(async (tx) => {
        const [locked] = await admissionsRepo.lock(tx, id);
        if (!locked) throw errors.notFound('Application');
        if (locked.stage === 'admitted') throw admittedAlready();
        if (locked.erased_at) throw erasedAlready();
        // An offer takes a seat in its class: it can't move into a class with none left (§13 (10)).
        const rte = body.rte ?? before.rte;
        // An offer that changes class or RTE takes a seat of the new kind (rte.md §13 (3)).
        if (
          locked.stage === 'offered' &&
          ((body.classId && body.classId !== before.classId) || rte !== before.rte)
        ) {
          const s = await seatsFor(tx, before.yearId, body.classId ?? before.classId, rte);
          if (s && s.taken >= s.limit)
            throw seatsFull(
              s.limit,
              s.taken,
              'Move it to Waitlisted first, or add seats to that class.',
              s.kind,
            );
        }
        const data: Record<string, unknown> = { updatedBy: meta.actorId, ...rteFields(body) };
        if (!rte && (body.rteRef || body.rteAllottedOn))
          throw invalid('rte', 'Tick RTE seat to keep allotment details');
        for (const [k, v] of Object.entries(body)) {
          if (v === undefined || k.startsWith('rte')) continue;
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

    async move(
      who: Principal,
      id: string,
      body: Move,
      meta: AuditRequestMeta,
    ): Promise<Application> {
      let beyond = false;
      await ctx.db.$transaction(async (tx) => {
        const [locked] = await admissionsRepo.lock(tx, id);
        if (!locked) throw errors.notFound('Application');
        const from = locked.stage as AdmissionStage;
        if (from === 'admitted') throw admittedAlready();
        if (locked.erased_at) throw erasedAlready();
        if (body.stage === 'admitted')
          throw errors.conflict('Admit it with Admit as student: that makes the student.');
        if (!canMove(from, body.stage))
          throw errors.conflict(
            `An application at ${ADMISSION_STAGE_LABEL[from]} can't move to ${ADMISSION_STAGE_LABEL[body.stage]}.`,
          );
        if (body.stage === 'applied' && (from === 'rejected' || from === 'withdrawn') && !body.note)
          throw invalid('note', 'Say why it is reopened');
        const row = (await admissionsRepo.find(tx, id))!;
        const plan = (await admissionsRepo.plans(tx, row.yearId)).get(row.classId);
        if (body.stage === 'test' && !plan?.test)
          throw errors.conflict(
            `${classLabel(row.schoolClass.name, row.schoolClass.stream)} has no test or interview. The principal can turn it on under Seats.`,
          );
        const s =
          body.stage === 'offered' ? await seatsFor(tx, row.yearId, row.classId, row.rte) : null;
        if (s) {
          if (s.taken >= s.limit) {
            if (!body.beyondSeats)
              throw seatsFull(
                s.limit,
                s.taken,
                'Waitlist it, or the principal can offer beyond the seats.',
                s.kind,
              );
            if (!scopeFor(who, P.seats)) throw errors.forbidden(P.seats);
            beyond = true;
          }
        }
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
          after: {
            ...auditOf(after),
            withNote: !!body.note,
            ...(beyond ? { beyondSeats: true } : {}),
          },
        });
      });
      return one(id);
    },

    /**
     * Admit an offered application: the student is made from it in its year's section, and it
     * becomes Admitted in the same transaction (admissions.md §13 (12)–(16)).
     */
    async admit(who: Principal, id: string, body: Admit, meta: AuditRequestMeta) {
      if (!scopeFor(who, STUDENTS_PERMISSIONS.studentManage))
        throw errors.forbidden(STUDENTS_PERMISSIONS.studentManage);
      const a = await admissionsRepo.find(ctx.db, id);
      if (!a) throw errors.notFound('Application');
      if (a.stage === 'admitted') throw admittedAlready();
      if (a.erasedAt) throw erasedAlready();
      if (a.stage !== 'offered')
        throw errors.conflict(
          'Only an offered application can be admitted. Offer it a seat first.',
        );
      const year = (await openYears()).find((y) => y.id === a.yearId);
      if (!year) throw errors.conflict('Its academic year has ended.');
      const cls = (await listYearClasses(ctx.db, a.yearId)).find((c) => c.id === a.classId);
      if (!cls?.sections.some((s) => s.id === body.sectionId))
        throw invalid('sectionId', `Choose a section of ${cls?.label ?? 'its class'}`);
      const data = AdmissionSchema.safeParse({
        admissionNo: body.admissionNo ?? null,
        admittedOn: body.admittedOn,
        student: {
          firstName: a.firstName,
          lastName: a.lastName,
          gender: body.gender,
          dob: body.dob,
          previousSchool: a.previousSchool,
        },
        guardians: [
          {
            name: a.guardianName,
            phone: a.guardianPhone,
            email: a.guardianEmail,
            relation: a.guardianRelation,
            isPrimary: true,
          },
        ],
        enrollment: { sectionId: body.sectionId, rollNo: body.rollNo ?? null },
      });
      if (!data.success)
        throw new AppError('VALIDATION_ERROR', 400, 'Check the application’s details first.', {
          errors: data.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      await admitStudent(ctx, year, data.data, meta, async (tx, studentId) => {
        const [locked] = await admissionsRepo.lock(tx, id);
        // Someone else moved or admitted it meanwhile: nothing is made.
        if (locked?.stage !== 'offered')
          throw errors.conflict('It was moved meanwhile. Open it again.');
        const after = await admissionsRepo.update(tx, id, {
          stage: 'admitted',
          studentId,
          stageNote: null,
          stageChangedAt: new Date(),
          stageChangedBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'admissions.application.admit',
          entity: 'admission_application',
          entityId: id,
          before: { stage: 'offered' },
          after: { ...auditOf(after), studentId, sectionId: body.sectionId },
        });
      });
      // An RTE seat: on the RTE register for its year, with that year's RTE concession asked for.
      if (a.rte && rteOn()) {
        const admitted = await admissionsRepo.find(ctx.db, id);
        if (admitted?.studentId)
          await markRte(
            ctx,
            {
              studentId: admitted.studentId,
              yearId: a.yearId,
              allottedOn: a.rteAllottedOn
                ? fromDbDate(a.rteAllottedOn)
                : (body.admittedOn ?? todayIst()),
              allotmentRef: a.rteRef,
              note: `Admitted from application ${applicationNo(a.seq)}`,
            },
            meta,
          );
      }
      return one(id);
    },

    /**
     * Take the class's admission form fee at the counter (§13 (28)–(29)): a fees receipt from
     * the application's year series in the collector's day book. Needs `fees:payment:collect`.
     */
    async takeFormFee(who: Principal, id: string, body: FormFee, meta: AuditRequestMeta) {
      if (!scopeFor(who, FEES_PERMISSIONS.paymentCollect))
        throw errors.forbidden(FEES_PERMISSIONS.paymentCollect);
      if (!ctx.registry.isEnabled('fees'))
        throw errors.conflict('Fees is off for this school, so form fees can’t be taken.');
      const a = await admissionsRepo.find(ctx.db, id);
      if (!a) throw errors.notFound('Application');
      if (a.erasedAt) throw erasedAlready();
      if (['admitted', 'rejected', 'withdrawn'].includes(a.stage))
        throw errors.conflict('The form fee is taken while the application is open.');
      const fee = (await admissionsRepo.plans(ctx.db, a.yearId)).get(a.classId)?.formFeePaise;
      if (!fee) throw errors.conflict('No form fee is set for this class.');
      const year = await getAcademicYear(ctx.db, a.yearId);
      const label = classLabel(a.schoolClass.name, a.schoolClass.stream);
      await takeFormFee(
        ctx,
        {
          applicationId: a.id,
          yearId: a.yearId,
          amountPaise: fee,
          mode: body.mode,
          reference: body.reference,
          receivedFrom: a.guardianName!,
          forText: `Admission form fee · ${applicationNo(a.seq)} · ${label}, ${year?.label ?? ''}`,
          idempotencyKey: body.idempotencyKey,
        },
        meta,
      );
      return one(id);
    },

    async seats(who: Principal, yearId: string): Promise<Seats> {
      const years = await openYears();
      if (!years.some((y) => y.id === yearId)) throw errors.notFound('Academic year');
      const [classes, plans, counts, rteTaken] = await Promise.all([
        listYearClasses(ctx.db, yearId),
        admissionsRepo.plans(ctx.db, yearId),
        admissionsRepo.byClass(ctx.db, yearId),
        admissionsRepo.rteTaken(ctx.db, yearId),
      ]);
      return {
        yearId,
        canManage: !!scopeFor(who, P.seats),
        rteOn: rteOn(),
        classes: classes.map((c) => {
          const n = (s: AdmissionStage) => counts.get(c.id)?.get(s) ?? 0;
          return {
            classId: c.id,
            label: c.label,
            seats: plans.get(c.id)?.seats ?? null,
            test: plans.get(c.id)?.test ?? false,
            formFeePaise: plans.get(c.id)?.formFeePaise ?? null,
            rteSeats: plans.get(c.id)?.rteSeats ?? null,
            rteTaken: rteTaken.get(c.id) ?? 0,
            offered: n('offered'),
            admitted: n('admitted'),
            waitlisted: n('waitlisted'),
            inProgress: n('enquiry') + n('applied') + n('test'),
          };
        }),
      };
    },

    async setSeats(who: Principal, body: SeatsPut, meta: AuditRequestMeta): Promise<Seats> {
      const years = await openYears();
      if (!years.some((y) => y.id === body.yearId))
        throw invalid('yearId', 'Choose this year or a later one');
      const classes = new Set((await listYearClasses(ctx.db, body.yearId)).map((c) => c.id));
      body.classes.forEach((c, i) => {
        if (!classes.has(c.classId))
          throw invalid(`classes.${i}.classId`, 'Choose a class of this year');
      });
      await ctx.db.$transaction(async (tx) => {
        const before = await admissionsRepo.plans(tx, body.yearId);
        // A form fee or RTE seats left out stay as they are.
        const wanted = body.classes.map((c) => ({
          ...c,
          formFeePaise:
            c.formFeePaise === undefined
              ? (before.get(c.classId)?.formFeePaise ?? null)
              : c.formFeePaise,
          rteSeats:
            c.rteSeats === undefined ? (before.get(c.classId)?.rteSeats ?? null) : c.rteSeats,
        }));
        wanted.forEach((c, i) => {
          if (c.rteSeats != null && c.seats != null && c.rteSeats > c.seats)
            throw invalid(`classes.${i}.rteSeats`, 'More RTE seats than seats');
        });
        const changed = wanted.filter((c) => {
          const b = before.get(c.classId);
          return (
            (b?.seats ?? null) !== c.seats ||
            (b?.test ?? false) !== c.test ||
            (b?.formFeePaise ?? null) !== c.formFeePaise ||
            (b?.rteSeats ?? null) !== c.rteSeats
          );
        });
        for (const c of changed)
          await admissionsRepo.upsertPlan(tx, body.yearId, c.classId, {
            seats: c.seats,
            test: c.test,
            formFeePaise: c.formFeePaise,
            rteSeats: c.rteSeats,
            updatedBy: meta.actorId,
          });
        if (changed.length)
          await ctx.audit.record(tx, meta, {
            action: 'admissions.seats.update',
            entity: 'admission_class_plan',
            entityId: body.yearId,
            before: {
              classes: changed.map((c) => ({
                classId: c.classId,
                seats: before.get(c.classId)?.seats ?? null,
                test: before.get(c.classId)?.test ?? false,
                formFeePaise: before.get(c.classId)?.formFeePaise ?? null,
                rteSeats: before.get(c.classId)?.rteSeats ?? null,
              })),
            },
            after: { classes: changed },
          });
      });
      return this.seats(who, body.yearId);
    },
  };
}
