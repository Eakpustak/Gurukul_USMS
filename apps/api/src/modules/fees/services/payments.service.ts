import {
  CLEARANCE_MODES,
  FEES_PERMISSIONS,
  PAYMENT_MODE_LABEL,
  paiseInWords,
  todayIst,
  type FeePayment,
  type FeePaymentBounceSchema,
  type FeePaymentCancelSchema,
  type FeePaymentInputSchema,
  type FeePaymentList,
  type FeePaymentQuerySchema,
  type FeeReceipt,
  type PaymentMode,
  type PaymentStatus,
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
import { getAcademicYear, getSchoolContact, takeNumber } from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { paymentsRepo, type PaymentRow } from '../repo/payments.repo.js';
import { onlineRepo } from '../repo/online.repo.js';
import { cashbookService } from './cashbook.service.js';
import { sendRefund } from './refunds.js';
import { settle } from './settle.js';

type Input = z.output<typeof FeePaymentInputSchema>;
type Cancel = z.output<typeof FeePaymentCancelSchema>;
type Bounce = z.output<typeof FeePaymentBounceSchema>;
type Query = z.output<typeof FeePaymentQuerySchema>;

const P = FEES_PERMISSIONS;
const LIST_LIMIT = 500;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const audit = (p: {
  studentId: string | null;
  applicationId?: string | null;
  academicYearId: string;
  amountPaise: number;
  mode: string;
  reference: string | null;
  receiptNo: string | null;
  status: string;
}) => ({
  studentId: p.studentId,
  ...(p.applicationId ? { applicationId: p.applicationId } : {}),
  yearId: p.academicYearId,
  amountPaise: p.amountPaise,
  mode: p.mode,
  reference: p.reference,
  receiptNo: p.receiptNo,
  status: p.status,
});

/**
 * Counter collection (fees slice 5). Cash, UPI and card count at once and get a receipt
 * number from the year's receipt series; cheques and bank transfers wait until the accountant
 * marks them cleared (or bounced). A payment that counts goes on the ledger and pays the
 * oldest dues first; anything left is advance credit used against later dues of the year.
 * Only `fees:receipt:cancel` cancels a receipt (reason required); the number is kept.
 */
export function paymentsService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const cashbook = cashbookService(ctx);

  async function yearOrFail(id: string) {
    const y = await getAcademicYear(ctx.db, id);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  async function oneOrFail(id: string) {
    const p = await paymentsRepo.find(ctx.db, id);
    if (!p) throw errors.notFound('Payment');
    return p;
  }

  async function shape(rows: PaymentRow[]): Promise<FeePayment[]> {
    if (!rows.length) return [];
    const byYear = new Map<string, string[]>();
    for (const r of rows)
      if (r.studentId)
        byYear.set(r.academicYearId, [...(byYear.get(r.academicYearId) ?? []), r.studentId]);
    const students = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
    for (const [yearId, ids] of byYear)
      students.set(yearId, await studentsInYear(ctx.db, ids, yearId));
    const names = await concessionRepo.names(
      ctx.db,
      rows.flatMap((r) => [r.collectedBy, r.clearedBy, r.cancelledBy]),
    );
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return rows.map((r) => {
      const s = r.studentId ? students.get(r.academicYearId)?.get(r.studentId) : undefined;
      const counts = r.status === 'paid';
      const allocated = counts ? r.allocations.reduce((t, a) => t + a.amountPaise, 0) : 0;
      // An admission form fee is all for the form: no dues, no credit.
      const isForm = r.purpose === 'admission_form';
      return {
        id: r.id,
        receiptNo: r.receiptNo,
        student: r.studentId
          ? {
              id: r.studentId,
              name: s?.name ?? 'Unknown student',
              admissionNo: s?.admissionNo ?? '',
              classLabel: s?.placement
                ? `${s.placement.classLabel} ${s.placement.sectionName}`
                : null,
            }
          : null,
        form: isForm
          ? {
              applicationId: r.applicationId!,
              forText: r.forText!,
              receivedFrom: r.receivedFrom,
            }
          : null,
        yearId: r.academicYearId,
        mode: r.mode as PaymentMode,
        amountPaise: r.amountPaise,
        reference: r.reference,
        bankName: r.bankName,
        instrumentDate: r.instrumentDate ? ymd(r.instrumentDate) : null,
        note: r.note,
        status: r.status as PaymentStatus,
        receivedOn: ymd(r.receivedOn),
        collectedBy: name(r.collectedBy),
        paidAt: r.paidAt?.toISOString() ?? null,
        clearedBy: name(r.clearedBy),
        bouncedAt: r.bouncedAt?.toISOString() ?? null,
        bounceNote: r.bounceNote,
        cancelledAt: r.cancelledAt?.toISOString() ?? null,
        cancelledBy: name(r.cancelledBy),
        cancelReason: r.cancelReason,
        allocations: counts
          ? [
              ...r.allocations
                .reduce(
                  (m, a) => {
                    const due = a.due ?? a.fine!.due;
                    const kind = (a.fineId ? 'fine' : 'dues') as 'fine' | 'dues';
                    const dueId = a.dueId ?? a.fine!.due.id;
                    const key = `${dueId}|${kind}`;
                    const x = m.get(key) ?? {
                      dueId,
                      installment: due.name,
                      kind,
                      amountPaise: 0,
                      at: due.dueOn.getTime(),
                    };
                    x.amountPaise += a.amountPaise;
                    return m.set(key, x);
                  },
                  new Map<
                    string,
                    {
                      dueId: string;
                      installment: string;
                      kind: 'fine' | 'dues';
                      amountPaise: number;
                      at: number;
                    }
                  >(),
                )
                .values(),
            ]
              // Money released from a reduced due nets out (slice 13).
              .filter((a) => a.amountPaise !== 0)
              .sort((a, b) => a.at - b.at || (a.kind === 'dues' ? -1 : 1))
              .map(({ at: _at, ...rest }) => rest)
          : [],
        creditPaise: counts && !isForm ? r.amountPaise - allocated : 0,
        feePaise: r.feePaise,
        gateway: r.gateway as FeePayment['gateway'],
        gatewayMethod: r.gatewayMethod,
        refund: r.refund
          ? {
              id: r.refund.id,
              amountPaise: r.refund.amountPaise,
              status: r.refund.status as NonNullable<FeePayment['refund']>['status'],
              failureReason: r.refund.failureReason,
              updatedAt: r.refund.updatedAt.toISOString(),
            }
          : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  const shapeOne = async (id: string) => (await shape([await oneOrFail(id)]))[0]!;

  /** The numbering context of a payment's academic year (read before the transaction). */
  async function yearContext(yearId: string) {
    const y = await yearOrFail(yearId);
    return { label: y.label, startYear: Number(y.startDate.slice(0, 4)) };
  }

  /** The next receipt number of that year (inside the transaction). */
  const receiptNo = (tx: Tx, year: { label: string; startYear: number }) =>
    takeNumber(tx, 'receipt', year, { exists: (v) => paymentsRepo.receiptTaken(tx, v) });

  /** Ledger entry and allocations for a payment that now counts. */
  async function counted(
    tx: Tx,
    p: {
      id: string;
      studentId: string | null;
      academicYearId: string;
      amountPaise: number;
      mode: string;
    },
    no: string,
    actorId: string | null,
  ) {
    if (!p.studentId) return; // an admission form fee: no student ledger
    await paymentsRepo.addLedger(tx, {
      studentId: p.studentId,
      yearId: p.academicYearId,
      kind: 'payment',
      amountPaise: -p.amountPaise,
      description: `Receipt ${no} · ${PAYMENT_MODE_LABEL[p.mode as PaymentMode]}`,
      refId: p.id,
      createdBy: actorId,
    });
    await settle(ctx, tx, p.studentId, p.academicYearId, actorId);
  }

  return {
    yearContext,

    /**
     * An online payment the gateway has confirmed (fees slice 11): a receipt at once, on the
     * ledger, paying the oldest dues first. Inside the caller's transaction, student locked.
     * Not tied to any collector's cashbook.
     */
    async recordOnline(
      tx: Tx,
      numbering: { label: string; startYear: number },
      o: {
        /** Null for an admission form fee (then `form` is set). */
        studentId: string | null;
        form?: { applicationId: string; receivedFrom: string | null; forText: string };
        yearId: string;
        amountPaise: number;
        feePaise: number;
        gateway: string;
        gatewayMethod: string | null;
        reference: string;
        idempotencyKey: string;
        actorId: string | null;
      },
    ) {
      const no = await receiptNo(tx, numbering);
      const created = await paymentsRepo.create(tx, {
        studentId: o.studentId,
        yearId: o.yearId,
        ...(o.form
          ? {
              purpose: 'admission_form' as const,
              applicationId: o.form.applicationId,
              receivedFrom: o.form.receivedFrom,
              forText: o.form.forText,
            }
          : {}),
        mode: 'online',
        amountPaise: o.amountPaise,
        reference: o.reference,
        bankName: null,
        instrumentDate: null,
        note: null,
        status: 'paid',
        receiptNo: no,
        receivedOn: asDate(todayIst()),
        idempotencyKey: o.idempotencyKey,
        collectedBy: null,
        paidAt: new Date(),
        feePaise: o.feePaise,
        gateway: o.gateway,
        gatewayMethod: o.gatewayMethod,
      });
      await counted(tx, created, no, o.actorId);
      return created;
    },

    /** Send a cancelled online receipt's refund again (after the gateway refused it). */
    async retryRefund(id: string, meta: AuditRequestMeta): Promise<FeePayment> {
      const p = await oneOrFail(id);
      if (p.refund?.status !== 'failed')
        throw errors.conflict('Only a refund that failed can be sent again.');
      await ctx.db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'fees.refund.retry',
          entity: 'fee_refund',
          entityId: p.refund!.id,
          before: { status: 'failed', reason: p.refund!.failureReason },
        }),
      );
      await sendRefund(ctx, id);
      changed();
      return shapeOne(id);
    },

    async list(who: Principal, q: Query): Promise<FeePaymentList> {
      const rows = await paymentsRepo.list(
        ctx.db,
        { status: q.status, on: q.on ? asDate(q.on) : undefined, studentId: q.studentId },
        LIST_LIMIT,
      );
      return {
        data: await shape(rows),
        paidPaise: rows.filter((r) => r.status === 'paid').reduce((t, r) => t + r.amountPaise, 0),
        pendingCount: await paymentsRepo.countPending(ctx.db),
        canCollect: scopeFor(who, P.paymentCollect) !== null,
        canCancel: scopeFor(who, P.receiptCancel) !== null,
      };
    },

    async get(id: string) {
      return shapeOne(id);
    },

    /**
     * Take a payment. A retry with the same idempotency key returns the first payment (same
     * student and amount), so a double click or a lost response never charges twice.
     */
    async collect(body: Input, meta: AuditRequestMeta): Promise<FeePayment> {
      const replay = await paymentsRepo.findByKey(ctx.db, body.idempotencyKey);
      if (replay) {
        if (replay.studentId !== body.studentId || replay.amountPaise !== body.amountPaise)
          throw errors.conflict('This payment key was already used for a different payment.');
        return (await shape([replay]))[0]!;
      }
      const year = await yearOrFail(body.yearId);
      const s = (await studentsInYear(ctx.db, [body.studentId], year.id)).get(body.studentId);
      if (!s) throw errors.notFound('Student');
      if (!s.placement) throw invalid('studentId', `${s.name} isn't in a class in ${year.label}.`);

      const waits = CLEARANCE_MODES.includes(body.mode);
      const numbering = await yearContext(year.id);
      let id: string;
      try {
        id = await ctx.db.$transaction(async (tx) => {
          await paymentsRepo.lockStudent(tx, body.studentId);
          // A closed day locks the counter (fees.md §13).
          await cashbook.assertOpen(tx, meta.actorId, 'yours');
          const no = waits ? null : await receiptNo(tx, numbering);
          const now = new Date();
          const created = await paymentsRepo.create(tx, {
            studentId: body.studentId,
            yearId: year.id,
            mode: body.mode,
            amountPaise: body.amountPaise,
            reference: body.reference ?? null,
            bankName: body.bankName ?? null,
            instrumentDate: body.instrumentDate ? asDate(body.instrumentDate) : null,
            note: body.note ?? null,
            status: waits ? 'pending' : 'paid',
            receiptNo: no,
            receivedOn: asDate(todayIst()),
            idempotencyKey: body.idempotencyKey,
            collectedBy: meta.actorId,
            paidAt: waits ? null : now,
          });
          if (no) await counted(tx, created, no, meta.actorId);
          await ctx.audit.record(tx, meta, {
            action: 'fees.payment.create',
            entity: 'fee_payment',
            entityId: created.id,
            after: audit(created),
          });
          return created.id;
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        // Same key raced in from another request: hand back the one that won.
        const won = await paymentsRepo.findByKey(ctx.db, body.idempotencyKey);
        if (!won) throw e;
        return (await shape([won]))[0]!;
      }
      changed();
      return shapeOne(id);
    },

    /** A cheque or transfer has cleared: it counts now and gets its receipt number. */
    async clear(id: string, meta: AuditRequestMeta): Promise<FeePayment> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('Only a payment waiting to clear can be cleared.');
      const numbering = await yearContext(before.academicYearId);
      await ctx.db.$transaction(async (tx) => {
        // Form fees count at once (§13 (29)), so a payment waiting to clear has a student.
        await paymentsRepo.lockStudent(tx, before.studentId!);
        // It lands in the book of whoever took it, today.
        await cashbook.assertOpen(
          tx,
          before.collectedBy,
          before.collectedBy === meta.actorId ? 'yours' : 'theirs',
        );
        const no = await receiptNo(tx, numbering);
        const moved = await paymentsRepo.transition(tx, id, 'pending', {
          status: 'paid',
          receiptNo: no,
          paidAt: new Date(),
          clearedBy: meta.actorId,
        });
        if (!moved) throw errors.conflict('This payment changed meanwhile. Reload and retry.');
        await counted(tx, before, no, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'fees.payment.clear',
          entity: 'fee_payment',
          entityId: id,
          before: audit(before),
          after: audit({ ...before, status: 'paid', receiptNo: no }),
        });
      });
      changed();
      return shapeOne(id);
    },

    /** A cheque or transfer didn't clear. It never counted, so nothing else changes. */
    async bounce(id: string, body: Bounce, meta: AuditRequestMeta): Promise<FeePayment> {
      const before = await oneOrFail(id);
      if (before.status !== 'pending')
        throw errors.conflict('Only a payment waiting to clear can be marked bounced.');
      await ctx.db.$transaction(async (tx) => {
        const moved = await paymentsRepo.transition(tx, id, 'pending', {
          status: 'bounced',
          bouncedAt: new Date(),
          bouncedBy: meta.actorId,
          bounceNote: body.note ?? null,
        });
        if (!moved) throw errors.conflict('This payment changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.payment.bounce',
          entity: 'fee_payment',
          entityId: id,
          before: audit(before),
          after: { ...audit({ ...before, status: 'bounced' }), note: body.note ?? null },
        });
      });
      changed();
      return shapeOne(id);
    },

    /** Cancel an issued receipt: number kept, money reversed on the ledger, dues owed again. */
    async cancel(id: string, body: Cancel, meta: AuditRequestMeta): Promise<FeePayment> {
      const before = await oneOrFail(id);
      if (before.status !== 'paid' || before.mode === 'carry' || before.mode === 'opening')
        throw errors.conflict('Only a paid receipt can be cancelled.');
      const sid = before.studentId;
      await ctx.db.$transaction(async (tx) => {
        if (sid) await paymentsRepo.lockStudent(tx, sid);
        else await paymentsRepo.lockApplication(tx, before.applicationId!);
        // Cash going back out of the collector's drawer today needs their day open.
        if (before.mode === 'cash') await cashbook.assertOpen(tx, before.collectedBy, 'theirs');
        const moved = await paymentsRepo.transition(tx, id, 'paid', {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledBy: meta.actorId,
          cancelReason: body.reason,
        });
        if (!moved) throw errors.conflict('This receipt changed meanwhile. Reload and retry.');
        if (sid) {
          await paymentsRepo.addLedger(tx, {
            studentId: sid,
            yearId: before.academicYearId,
            kind: 'reversal',
            amountPaise: before.amountPaise,
            description: `Receipt ${before.receiptNo} cancelled: ${body.reason}`,
            refId: id,
            createdBy: meta.actorId,
          });
          // Dues it paid are open again; other unused credit may cover them.
          await settle(ctx, tx, sid, before.academicYearId, meta.actorId);
        }
        // Online: the parent gets back what they paid, convenience fee included (slice 11).
        if (before.mode === 'online')
          await onlineRepo.createRefund(tx, {
            paymentId: id,
            provider: before.gateway!,
            amountPaise: before.amountPaise + before.feePaise,
            requestedBy: meta.actorId,
          });
        await ctx.audit.record(tx, meta, {
          action: 'fees.receipt.cancel',
          entity: 'fee_payment',
          entityId: id,
          before: audit(before),
          after: { ...audit({ ...before, status: 'cancelled' }), reason: body.reason },
        });
      });
      if (before.mode === 'online') await sendRefund(ctx, id);
      changed();
      return shapeOne(id);
    },

    /**
     * An admission form fee at the counter (admissions.md §13 (28)–(29)): a receipt from the
     * year's series at once, in the collector's day book, against the application (no student,
     * no ledger). One paid per application; a retry with the same key returns the first.
     */
    async collectFormFee(
      o: {
        applicationId: string;
        yearId: string;
        amountPaise: number;
        mode: 'cash' | 'upi' | 'card';
        reference: string | null;
        receivedFrom: string;
        forText: string;
        idempotencyKey: string;
      },
      meta: AuditRequestMeta,
    ): Promise<FeePayment> {
      const replay = await paymentsRepo.findByKey(ctx.db, o.idempotencyKey);
      if (replay) {
        if (replay.applicationId !== o.applicationId || replay.amountPaise !== o.amountPaise)
          throw errors.conflict('This payment key was already used for a different payment.');
        return (await shape([replay]))[0]!;
      }
      const numbering = await yearContext(o.yearId);
      const paidAlready = () => errors.conflict('The form fee is already paid.');
      let id: string;
      try {
        id = await ctx.db.$transaction(async (tx) => {
          await paymentsRepo.lockApplication(tx, o.applicationId);
          if ((await paymentsRepo.formFeesOf(tx, [o.applicationId])).length) throw paidAlready();
          await cashbook.assertOpen(tx, meta.actorId, 'yours');
          const no = await receiptNo(tx, numbering);
          const created = await paymentsRepo.create(tx, {
            studentId: null,
            yearId: o.yearId,
            purpose: 'admission_form',
            applicationId: o.applicationId,
            receivedFrom: o.receivedFrom,
            forText: o.forText,
            mode: o.mode,
            amountPaise: o.amountPaise,
            reference: o.reference,
            bankName: null,
            instrumentDate: null,
            note: null,
            status: 'paid',
            receiptNo: no,
            receivedOn: asDate(todayIst()),
            idempotencyKey: o.idempotencyKey,
            collectedBy: meta.actorId,
            paidAt: new Date(),
          });
          await ctx.audit.record(tx, meta, {
            action: 'fees.payment.create',
            entity: 'fee_payment',
            entityId: created.id,
            after: { ...audit(created), purpose: 'admission_form' },
          });
          return created.id;
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const won = await paymentsRepo.findByKey(ctx.db, o.idempotencyKey);
        if (!won) throw paidAlready();
        return (await shape([won]))[0]!;
      }
      changed();
      return shapeOne(id);
    },

    /** Paid form fees of these applications, by application. */
    async formFeesOf(applicationIds: string[]) {
      const rows = await paymentsRepo.formFeesOf(ctx.db, applicationIds);
      return new Map(
        rows.map((r) => [
          r.applicationId!,
          {
            paymentId: r.id,
            receiptNo: r.receiptNo!,
            amountPaise: r.amountPaise,
            mode: r.mode as 'cash' | 'upi' | 'card' | 'online',
            paidAt: r.paidAt!.toISOString(),
          },
        ]),
      );
    },

    /** Everything a printed receipt shows. Only payments that got a receipt number. */
    async receipt(id: string): Promise<FeeReceipt> {
      const p = await shapeOne(id);
      if (!p.receiptNo) throw errors.notFound('Receipt');
      const year = await yearOrFail(p.yearId);
      return {
        ...p,
        school: await getSchoolContact(ctx.db, ctx.config.SCHOOL_NAME),
        yearLabel: year.label,
        balancePaise: p.student
          ? await paymentsRepo.balancePaise(ctx.db, p.student.id, p.yearId)
          : 0,
        amountInWords: paiseInWords(p.amountPaise),
      };
    },
  };
}
