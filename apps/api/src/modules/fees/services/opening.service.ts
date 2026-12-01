import { randomUUID } from 'node:crypto';
import {
  FEES_PERMISSIONS,
  formatPaise,
  parseSignedRupees,
  todayIst,
  type FeeAdjustmentDecisionSchema,
  type ImportIssue,
  type ImportRowOutcome,
  type OpeningBatch,
  type OpeningBatchList,
  type OpeningBatchStatus,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import type { StoredRows } from '../../../platform/imports.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getAcademicYear, listAcademicYears } from '../../core-settings/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { yearRoll, type YearRollStudent } from '../../students/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { openingRepo, type OpeningBatchRow } from '../repo/opening.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { settle } from './settle.js';

type Decision = z.output<typeof FeeAdjustmentDecisionSchema>;

const P = FEES_PERMISSIONS;
const PAGE = '/fees/opening-balances';
const LIST_LIMIT = 50;
const reviewKey = (id: string) => `fees.opening:${id}`;
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const cell = (v: string | undefined) => (v ?? '').trim();

interface Valid {
  row: number;
  student: YearRollStudent;
  amountPaise: number;
  note: string | null;
}

/**
 * Opening balances (fees slice 16; rules in fees.md §13). The accountant imports one amount
 * per student (owed, or credit when negative) for the current year through Data tools; that
 * makes a batch the principal approves (not their own). Approved: owed amounts become one
 * "Opening balance" due on the batch's date (never fined) and credit becomes advance credit
 * (an opening payment, not a receipt). Once per student and year: a student who already has
 * one (or is waiting in another batch) is skipped or refused, as the import chooses.
 */
export function openingService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const approvers = async (tx: Tx, except: string | null) =>
    (await usersWithPermission(tx, P.adjustmentApprove)).filter((u) => u !== except);

  async function plan(rows: StoredRows, onDuplicate: 'skip' | 'reject') {
    const year = (await listAcademicYears(ctx.db)).find((y) => y.isCurrent) ?? null;
    const outcomes: ImportRowOutcome[] = [];
    const valid: Valid[] = [];
    if (!year) {
      for (const r of rows)
        outcomes.push({
          row: r.row,
          status: 'error',
          admissionNo: cell(r.raw.admission_no) || null,
          name: null,
          placement: null,
          issues: [
            {
              row: r.row,
              column: null,
              code: 'no_year',
              message: 'Set the current academic year first',
            },
          ],
        });
      return { year, outcomes, valid };
    }
    const roll = new Map(
      (await yearRoll(ctx.db, year.id)).map((s) => [s.admissionNo.toLowerCase(), s]),
    );
    const taken = await openingRepo.taken(ctx.db, year.id);
    const seen = new Map<string, number>();
    for (const r of rows) {
      const adm = cell(r.raw.admission_no);
      const s = adm ? roll.get(adm.toLowerCase()) : undefined;
      const base = {
        row: r.row,
        admissionNo: adm || null,
        name: s?.name ?? null,
        placement: s?.classLabel ?? null,
      };
      const issues: ImportIssue[] = [];
      const issue = (column: string | null, code: string, message: string) =>
        issues.push({ row: r.row, column, code, message });
      if (!adm) issue('Admission No', 'required', 'Enter the admission no.');
      else if (!s)
        issue('Admission No', 'not_found', `No student with this admission no. in ${year.label}`);
      const amountPaise = parseSignedRupees(cell(r.raw.amount));
      if (amountPaise === null)
        issue('Amount', 'invalid', 'Enter rupees, e.g. 4500 (owed) or -1200 (credit); not 0');
      const note = cell(r.raw.note) || null;
      if (note && note.length > 200) issue('Note', 'too_long', 'Up to 200 characters');
      if (s) {
        const first = seen.get(s.studentId);
        if (first !== undefined)
          issue(
            'Admission No',
            'duplicate',
            `Same student as row ${first}: one amount per student`,
          );
        else seen.set(s.studentId, r.row);
        if (!issues.length && taken.has(s.studentId)) {
          const why =
            taken.get(s.studentId) === 'applied'
              ? `Already has an opening balance for ${year.label}`
              : 'Already in a batch waiting for approval';
          if (onDuplicate === 'skip') {
            outcomes.push({
              ...base,
              status: 'skip',
              issues: [
                { row: r.row, column: 'Admission No', code: 'exists', message: `${why}, skipped` },
              ],
            });
            continue;
          }
          issue('Admission No', 'exists', why);
        }
      }
      if (issues.length) {
        outcomes.push({ ...base, status: 'error', issues });
        continue;
      }
      outcomes.push({ ...base, status: 'create', issues: [] });
      valid.push({ row: r.row, student: s!, amountPaise: amountPaise!, note });
    }
    return { year, outcomes, valid };
  }

  async function shape(rows: OpeningBatchRow[]): Promise<OpeningBatch[]> {
    if (!rows.length) return [];
    const names = await concessionRepo.names(
      ctx.db,
      rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
    );
    const years = new Map<string, { label: string; roll: Map<string, YearRollStudent> }>();
    for (const yearId of new Set(rows.map((r) => r.academicYearId))) {
      const y = await getAcademicYear(ctx.db, yearId);
      years.set(yearId, {
        label: y?.label ?? '',
        roll: new Map((await yearRoll(ctx.db, yearId)).map((s) => [s.studentId, s])),
      });
    }
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return rows.map((b) => {
      const y = years.get(b.academicYearId)!;
      return {
        id: b.id,
        year: { id: b.academicYearId, label: y.label },
        dueOn: ymd(b.dueOn),
        status: b.status as OpeningBatchStatus,
        rows: b.rows.map((r) => {
          const s = y.roll.get(r.studentId);
          return {
            studentId: r.studentId,
            name: s?.name ?? 'Unknown student',
            admissionNo: s?.admissionNo ?? '',
            classLabel: s?.classLabel ?? null,
            amountPaise: r.amountPaise,
            note: r.note,
            status: r.status as 'pending' | 'applied' | 'skipped',
          };
        }),
        owedPaise: b.rows.filter((r) => r.amountPaise > 0).reduce((t, r) => t + r.amountPaise, 0),
        creditPaise: b.rows.filter((r) => r.amountPaise < 0).reduce((t, r) => t - r.amountPaise, 0),
        requestedBy: name(b.requestedBy),
        requestedById: b.requestedBy,
        decidedBy: name(b.decidedBy),
        decidedAt: b.decidedAt?.toISOString() ?? null,
        decisionNote: b.decisionNote,
        createdAt: b.createdAt.toISOString(),
      };
    });
  }

  async function oneOrFail(id: string) {
    const b = await openingRepo.find(ctx.db, id);
    if (!b) throw errors.notFound('Batch');
    return b;
  }
  const shapeOne = async (id: string) => (await shape([await oneOrFail(id)]))[0]!;

  return {
    /** Data tools dry run. */
    async planImport(rows: StoredRows, onDuplicate: 'skip' | 'reject') {
      return { outcomes: (await plan(rows, onDuplicate)).outcomes };
    },

    /** Data tools commit: the valid rows become one batch waiting for the principal. */
    async commitImport(
      rows: StoredRows,
      onDuplicate: 'skip' | 'reject',
      meta: AuditRequestMeta,
      ref: { jobId: string; fileSha256: string },
    ) {
      const p = await plan(rows, onDuplicate);
      const skipped = p.outcomes.filter((o) => o.status === 'skip').length;
      if (!p.year || !p.valid.length) return { created: 0, skipped, outcomes: p.outcomes };
      const year = p.year;
      await ctx.db.$transaction(async (tx) => {
        const batch = await openingRepo.create(tx, {
          yearId: year.id,
          dueOn: asDate(todayIst()),
          jobId: ref.jobId,
          fileSha256: ref.fileSha256,
          requestedBy: meta.actorId,
          rows: p.valid.map((v) => ({
            row: v.row,
            studentId: v.student.studentId,
            amountPaise: v.amountPaise,
            note: v.note,
          })),
        });
        const owed = p.valid
          .filter((v) => v.amountPaise > 0)
          .reduce((t, v) => t + v.amountPaise, 0);
        const credit = p.valid
          .filter((v) => v.amountPaise < 0)
          .reduce((t, v) => t - v.amountPaise, 0);
        await ctx.audit.record(tx, meta, {
          action: 'fees.opening.create',
          entity: 'fee_opening_batch',
          entityId: batch.id,
          after: {
            yearId: year.id,
            students: p.valid.length,
            owedPaise: owed,
            creditPaise: credit,
            jobId: ref.jobId,
          },
        });
        await notify(tx, {
          userIds: await approvers(tx, meta.actorId),
          type: 'fees.opening.pending',
          title: `Opening balances to approve: ${p.valid.length} student${p.valid.length === 1 ? '' : 's'}, ${formatPaise(owed)} owed, ${formatPaise(credit)} credit`,
          body: null,
          link: PAGE,
          dedupeKey: reviewKey(batch.id),
        });
      });
      changed();
      return { created: p.valid.length, skipped, outcomes: p.outcomes };
    },

    async list(who: Principal): Promise<OpeningBatchList> {
      return {
        data: await shape(await openingRepo.list(ctx.db, LIST_LIMIT)),
        canImport: scopeFor(who, P.adjustmentWrite) !== null,
        canApprove: scopeFor(who, P.adjustmentApprove) !== null,
      };
    },

    /** The accountant picks when the owed amounts fall due (within the year). */
    async setDueOn(id: string, dueOn: string, meta: AuditRequestMeta): Promise<OpeningBatch> {
      const b = await oneOrFail(id);
      if (b.status !== 'pending')
        throw errors.conflict('Only a batch waiting for approval can change.');
      const y = await getAcademicYear(ctx.db, b.academicYearId);
      if (!y || dueOn < y.startDate || dueOn > y.endDate)
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          `Choose a date within ${y?.label ?? 'the year'}.`,
          {
            errors: [{ path: 'dueOn', message: `Within ${y?.label ?? 'the year'}` }],
          },
        );
      await ctx.db.$transaction(async (tx) => {
        const moved = await openingRepo.transition(tx, id, ['pending'], { dueOn: asDate(dueOn) });
        if (!moved) throw errors.conflict('This batch changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.opening.update',
          entity: 'fee_opening_batch',
          entityId: id,
          before: { dueOn: ymd(b.dueOn) },
          after: { dueOn },
        });
      });
      changed();
      return shapeOne(id);
    },

    /** Approve (apply every row, once per student and year) or decline. Not your own. */
    async decide(
      who: Principal,
      id: string,
      body: Decision,
      meta: AuditRequestMeta,
    ): Promise<OpeningBatch> {
      const b = await oneOrFail(id);
      if (b.status !== 'pending')
        throw errors.conflict('This batch has already been decided or withdrawn.');
      if (b.requestedBy && b.requestedBy === who.userId)
        throw errors.conflict('Someone else must approve opening balances you imported.');
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      const roll = new Map((await yearRoll(ctx.db, b.academicYearId)).map((s) => [s.studentId, s]));
      let applied = 0;
      await ctx.db.$transaction(
        async (tx) => {
          const moved = await openingRepo.transition(tx, id, ['pending'], {
            status,
            decidedBy: meta.actorId,
            decidedAt: new Date(),
            decisionNote: body.note ?? null,
          });
          if (!moved) throw errors.conflict('This batch has already been decided or withdrawn.');
          if (status === 'approved')
            for (const r of b.rows) {
              await paymentsRepo.lockStudent(tx, r.studentId);
              if (await openingRepo.appliedFor(tx, r.studentId, b.academicYearId)) {
                await openingRepo.markRow(tx, r.id, { status: 'skipped' });
                continue;
              }
              const note = r.note ? `: ${r.note}` : '';
              if (r.amountPaise > 0) {
                const due = await openingRepo.addDue(tx, {
                  studentId: r.studentId,
                  yearId: b.academicYearId,
                  dueOn: b.dueOn,
                  classLabel: roll.get(r.studentId)?.classLabel ?? 'Not in a class',
                  amountPaise: r.amountPaise,
                  raisedBy: b.requestedBy,
                });
                await paymentsRepo.addLedger(tx, {
                  studentId: r.studentId,
                  yearId: b.academicYearId,
                  kind: 'opening',
                  amountPaise: r.amountPaise,
                  description: `Opening balance owed${note}`,
                  refType: 'fee_due',
                  refId: due.id,
                  createdBy: meta.actorId,
                });
                await openingRepo.markRow(tx, r.id, { status: 'applied', dueId: due.id });
              } else {
                const pay = await openingRepo.addPayment(tx, {
                  studentId: r.studentId,
                  yearId: b.academicYearId,
                  amountPaise: -r.amountPaise,
                  key: randomUUID(),
                });
                await paymentsRepo.addLedger(tx, {
                  studentId: r.studentId,
                  yearId: b.academicYearId,
                  kind: 'opening',
                  amountPaise: r.amountPaise,
                  description: `Opening balance: credit${note}`,
                  refId: pay.id,
                  createdBy: meta.actorId,
                });
                await openingRepo.markRow(tx, r.id, { status: 'applied', paymentId: pay.id });
              }
              // Credit pays dues already raised; owed may be covered by credit there.
              await settle(ctx, tx, r.studentId, b.academicYearId, meta.actorId);
              applied++;
            }
          await ctx.audit.record(tx, meta, {
            action: `fees.opening.${body.decision}`,
            entity: 'fee_opening_batch',
            entityId: id,
            after: {
              status,
              applied,
              skipped: status === 'approved' ? b.rows.length - applied : 0,
              note: body.note ?? null,
            },
          });
          for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
          if (b.requestedBy && b.requestedBy !== meta.actorId)
            await notify(tx, {
              userIds: [b.requestedBy],
              type: `fees.opening.${status}`,
              title: `Opening balances ${status === 'approved' ? `applied for ${applied} student${applied === 1 ? '' : 's'}` : 'not approved'}`,
              body: body.note ?? null,
              link: PAGE,
              dedupeKey: `fees.opening.decided:${id}`,
            });
        },
        { timeout: 120_000 },
      );
      changed();
      return shapeOne(id);
    },

    /** Withdraw a batch still waiting (whoever imported it, or an approver). */
    async cancel(who: Principal, id: string, meta: AuditRequestMeta): Promise<OpeningBatch> {
      const b = await oneOrFail(id);
      if (b.status !== 'pending')
        throw errors.conflict('Only a batch waiting for approval can be withdrawn.');
      if (b.requestedBy !== who.userId && scopeFor(who, P.adjustmentApprove) === null)
        throw errors.forbidden(P.adjustmentApprove);
      await ctx.db.$transaction(async (tx) => {
        const moved = await openingRepo.transition(tx, id, ['pending'], { status: 'cancelled' });
        if (!moved) throw errors.conflict('This batch changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.opening.cancel',
          entity: 'fee_opening_batch',
          entityId: id,
          after: { status: 'cancelled' },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
      });
      changed();
      return shapeOne(id);
    },
  };
}
