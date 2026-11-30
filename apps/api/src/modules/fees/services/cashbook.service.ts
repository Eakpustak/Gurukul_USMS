import {
  FEES_PERMISSIONS,
  PAYMENT_MODES,
  formatPaise,
  todayIst,
  type CashDay,
  type CashDayApproveSchema,
  type CashDayCloseSchema,
  type CashDayReopenSchema,
  type CashDayStatus,
  type CashOutInputSchema,
  type CashOutKind,
  type Cashbook,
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
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { cashbookRepo, type CloseRow } from '../repo/cashbook.repo.js';
import { concessionRepo } from '../repo/concession.repo.js';

type Close = z.output<typeof CashDayCloseSchema>;
type CashOut = z.output<typeof CashOutInputSchema>;
type Approve = z.output<typeof CashDayApproveSchema>;
type Reopen = z.output<typeof CashDayReopenSchema>;

const P = FEES_PERMISSIONS;
const PAGE = '/fees/cashbook';
const reviewKey = (id: string) => `fees.cashclose:${id}`;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const sum = (rows: Array<{ amountPaise: number }>) => rows.reduce((t, r) => t + r.amountPaise, 0);

/** Thrown when something would change a closed book. */
export const dayClosed = (who: 'yours' | 'theirs') =>
  errors.conflict(
    who === 'yours'
      ? 'Your counter is closed for today. Ask the principal to reopen it.'
      : "The collector's counter is closed for today. Ask the principal to reopen it first.",
  );

/**
 * Day-end cashbook (fees slice 6). Each collector closes their own day: opening cash (counted
 * at their last close, carried forward) + cash receipts − their cash receipts cancelled that day
 * − cash handed over or banked = expected; they count the drawer. A difference needs a reason
 * and the principal's approval. A closed day locks that collector's counter until reopened.
 */
export function cashbookService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  /** The live book of a collector for a day: the close snapshot, or worked out now if open. */
  async function book(
    collectorId: string,
    day: string,
    names: Map<string, string>,
  ): Promise<CashDay> {
    const close = await cashbookRepo.liveClose(ctx.db, collectorId, day);
    const cashOuts = (await cashbookRepo.cashOutsOn(ctx.db, collectorId, day)).map((c) => ({
      id: c.id,
      kind: c.kind as CashOutKind,
      amountPaise: c.amountPaise,
      note: c.note,
      at: c.createdAt.toISOString(),
    }));
    const collector = { id: collectorId, name: names.get(collectorId) ?? 'Unknown' };
    if (close) return fromClose(close, collector, cashOuts, names);
    const live = await figures(collectorId, day);
    return {
      collector,
      day,
      status: 'open',
      ...live,
      countedPaise: null,
      differencePaise: null,
      cashOuts,
      close: null,
    };
  }

  function fromClose(
    c: CloseRow,
    collector: { id: string; name: string },
    cashOuts: CashDay['cashOuts'],
    names: Map<string, string>,
  ): CashDay {
    return {
      collector,
      day: ymd(c.day),
      status: c.status as CashDayStatus,
      openingPaise: c.openingPaise,
      cashInPaise: c.cashInPaise,
      cashCancelledPaise: c.cashCancelledPaise,
      cashOutPaise: c.cashOutPaise,
      expectedPaise: c.expectedPaise,
      countedPaise: c.countedPaise,
      differencePaise: c.differencePaise,
      byMode: c.byMode as CashDay['byMode'],
      totalPaise: c.totalPaise,
      cashOuts,
      close: {
        id: c.id,
        closedAt: c.closedAt.toISOString(),
        reason: c.reason,
        approvedBy: c.approvedBy ? (names.get(c.approvedBy) ?? null) : null,
        approvedAt: c.approvedAt?.toISOString() ?? null,
        approvalNote: c.approvalNote,
      },
    };
  }

  /** Figures of an open day, worked out from payments and cash outs. */
  async function figures(
    collectorId: string,
    day: string,
    db: PlatformContext['db'] | Tx = ctx.db,
  ) {
    const [last, paid, cancelled, outs] = await Promise.all([
      cashbookRepo.lastCloseBefore(db, collectorId, day),
      cashbookRepo.paidOn(db, day, collectorId),
      cashbookRepo.cashCancelledOn(db, day, collectorId),
      cashbookRepo.cashOutsOn(db, collectorId, day),
    ]);
    const openingPaise = last?.countedPaise ?? 0;
    const cashInPaise = sum(paid.filter((p) => p.mode === 'cash'));
    const cashCancelledPaise = sum(cancelled);
    const cashOutPaise = sum(outs);
    const byMode = PAYMENT_MODES.map((mode) => {
      const rows = paid.filter((p) => p.mode === mode);
      return { mode, count: rows.length, paise: sum(rows) };
    }).filter((m) => m.count > 0);
    return {
      openingPaise,
      cashInPaise,
      cashCancelledPaise,
      cashOutPaise,
      expectedPaise: openingPaise + cashInPaise - cashCancelledPaise - cashOutPaise,
      byMode,
      totalPaise: sum(paid),
    };
  }

  /** Earlier days with cash movement that the collector hasn't closed. */
  async function unclosedBefore(collectorId: string, day: string) {
    const days = await cashbookRepo.cashDaysBefore(ctx.db, collectorId, day);
    const closed = await cashbookRepo.closedDaysBefore(ctx.db, collectorId, day);
    return days.filter((d) => !closed.has(d));
  }

  const approvers = async (tx: Tx, except: string | null) =>
    (await usersWithPermission(tx, P.cashbookReopen)).filter((u) => u !== except);

  return {
    /**
     * Refuses when the collector's book for today is closed. Called (inside their transaction)
     * before anything that would land in it: a payment, a clearance, a cancellation, a cash out.
     */
    async assertOpen(tx: Tx, collectorId: string | null, who: 'yours' | 'theirs') {
      if (!collectorId) return;
      await cashbookRepo.lockCollector(tx, collectorId);
      if (await cashbookRepo.liveClose(tx, collectorId, todayIst())) throw dayClosed(who);
    },

    async view(who: Principal, day = todayIst()): Promise<Cashbook> {
      const today = todayIst();
      if (day > today) throw invalid('day', "A day that hasn't come yet has no book.");
      const canClose = scopeFor(who, P.cashbookClose) !== null;
      const canReadAll = scopeFor(who, P.cashbookRead) !== null;
      const canApprove = scopeFor(who, P.cashbookReopen) !== null;

      const collectors = new Set<string>();
      if (canReadAll) {
        for (const p of await cashbookRepo.paidOn(ctx.db, day))
          if (p.collectedBy) collectors.add(p.collectedBy);
        for (const p of await cashbookRepo.cashCancelledOn(ctx.db, day))
          if (p.collectedBy) collectors.add(p.collectedBy);
        for (const c of await cashbookRepo.cashOutCollectorsOn(ctx.db, day)) collectors.add(c);
        for (const c of await cashbookRepo.closesOn(ctx.db, day)) collectors.add(c.collectorId);
      }
      const closes = await cashbookRepo.closesOn(ctx.db, day);
      const names = await concessionRepo.names(ctx.db, [
        who.userId,
        ...collectors,
        ...closes.map((c) => c.approvedBy),
      ]);
      const all: CashDay[] = [];
      for (const c of collectors) all.push(await book(c, day, names));
      all.sort((a, b) => a.collector.name.localeCompare(b.collector.name));
      return {
        day,
        today,
        mine: canClose ? await book(who.userId, day, names) : null,
        unclosedDays: canClose ? await unclosedBefore(who.userId, day) : [],
        all,
        canClose,
        canReadAll,
        canApprove,
      };
    },

    /** Cash leaving your drawer today: handed over or banked. */
    async cashOut(who: Principal, body: CashOut, meta: AuditRequestMeta) {
      const day = todayIst();
      await ctx.db.$transaction(async (tx) => {
        await cashbookRepo.lockCollector(tx, who.userId);
        if (await cashbookRepo.liveClose(tx, who.userId, day)) throw dayClosed('yours');
        const f = await figures(who.userId, day, tx);
        if (body.amountPaise > f.expectedPaise)
          throw invalid(
            'amountPaise',
            `Only ${formatPaise(Math.max(f.expectedPaise, 0))} should be in your drawer now.`,
          );
        const row = await cashbookRepo.addCashOut(tx, {
          collectorId: who.userId,
          day,
          kind: body.kind,
          amountPaise: body.amountPaise,
          note: body.note,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.cash.out',
          entity: 'fee_cash_out',
          entityId: row.id,
          after: { day, kind: body.kind, amountPaise: body.amountPaise, note: body.note },
        });
      });
      changed();
      return this.view(who, day);
    },

    /**
     * Close your day. Earlier days with cash movement must be closed first. Counted = expected
     * closes at once; otherwise a reason is required and the principal is asked to approve.
     */
    async close(who: Principal, body: Close, meta: AuditRequestMeta) {
      const today = todayIst();
      if (body.day > today) throw invalid('day', "You can't close a day that hasn't come yet.");
      const earlier = await unclosedBefore(who.userId, body.day);
      if (earlier.length)
        throw errors.conflict(`Close ${earlier.map(showDay).join(', ')} first, in order.`);
      try {
        await ctx.db.$transaction(async (tx) => {
          await cashbookRepo.lockCollector(tx, who.userId);
          if (await cashbookRepo.liveClose(tx, who.userId, body.day))
            throw errors.conflict('This day is already closed.');
          const f = await figures(who.userId, body.day, tx);
          const difference = body.countedPaise - f.expectedPaise;
          if (difference !== 0 && !body.reason)
            throw invalid(
              'reason',
              `The drawer is ${formatPaise(Math.abs(difference))} ${difference < 0 ? 'short' : 'over'}. Say why; the principal will be asked to approve.`,
            );
          const status = difference === 0 ? 'closed' : 'awaiting_approval';
          const row = await cashbookRepo.createClose(tx, {
            collectorId: who.userId,
            day: body.day,
            status,
            ...f,
            countedPaise: body.countedPaise,
            differencePaise: difference,
            reason: body.reason ?? null,
          });
          await ctx.audit.record(tx, meta, {
            action: 'fees.cash.close',
            entity: 'fee_cash_close',
            entityId: row.id,
            after: {
              day: body.day,
              status,
              expectedPaise: f.expectedPaise,
              countedPaise: body.countedPaise,
              differencePaise: difference,
              totalPaise: f.totalPaise,
              reason: body.reason ?? null,
            },
          });
          if (status === 'awaiting_approval') {
            const name =
              (await concessionRepo.names(tx, [who.userId])).get(who.userId) ?? 'A collector';
            await notify(tx, {
              userIds: await approvers(tx, who.userId),
              type: 'fees.cash.mismatch',
              title: `${name}'s cash for ${showDay(body.day)} is ${formatPaise(Math.abs(difference))} ${difference < 0 ? 'short' : 'over'}`,
              body: body.reason ?? null,
              link: `${PAGE}?day=${body.day}`,
              dedupeKey: reviewKey(row.id),
            });
          }
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw errors.conflict('This day is already closed.');
        throw e;
      }
      changed();
      return this.view(who, body.day);
    },

    /** Accept a close with a cash difference. Not your own. */
    async approve(who: Principal, id: string, body: Approve, meta: AuditRequestMeta) {
      const c = await cashbookRepo.findClose(ctx.db, id);
      if (!c) throw errors.notFound('Day close');
      if (c.status !== 'awaiting_approval')
        throw errors.conflict('Only a close with a difference waits for approval.');
      if (c.collectorId === who.userId)
        throw errors.conflict('Someone else must approve the difference in your own cash.');
      await ctx.db.$transaction(async (tx) => {
        const moved = await cashbookRepo.transition(tx, id, ['awaiting_approval'], {
          status: 'closed',
          approvedBy: meta.actorId,
          approvedAt: new Date(),
          approvalNote: body.note ?? null,
        });
        if (!moved) throw errors.conflict('This close changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.cash.approve',
          entity: 'fee_cash_close',
          entityId: id,
          before: { status: c.status, differencePaise: c.differencePaise },
          after: { status: 'closed', note: body.note ?? null },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
        if (c.collectorId !== meta.actorId)
          await notify(tx, {
            userIds: [c.collectorId],
            type: 'fees.cash.approved',
            title: `Your cash difference for ${showDay(ymd(c.day))} was accepted`,
            body: body.note ?? null,
            link: `${PAGE}?day=${ymd(c.day)}`,
            dedupeKey: `fees.cashclose.approved:${id}`,
          });
      });
      changed();
      return this.view(who, ymd(c.day));
    },

    /** Reopen a closed day (reason required): the collector can work in it again and re-close. */
    async reopen(who: Principal, id: string, body: Reopen, meta: AuditRequestMeta) {
      const c = await cashbookRepo.findClose(ctx.db, id);
      if (!c) throw errors.notFound('Day close');
      if (c.status === 'reopened') throw errors.conflict('This day is already open again.');
      const day = ymd(c.day);
      const later = await cashbookRepo.lastCloseBefore(ctx.db, c.collectorId, '9999-12-31');
      if (later && ymd(later.day) > day)
        throw errors.conflict(
          `${showDay(ymd(later.day))} is closed after it. Reopen the latest day first.`,
        );
      await ctx.db.$transaction(async (tx) => {
        await cashbookRepo.lockCollector(tx, c.collectorId);
        const moved = await cashbookRepo.transition(tx, id, ['closed', 'awaiting_approval'], {
          status: 'reopened',
          reopenedBy: meta.actorId,
          reopenedAt: new Date(),
          reopenReason: body.reason,
        });
        if (!moved) throw errors.conflict('This close changed meanwhile. Reload and retry.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.cash.reopen',
          entity: 'fee_cash_close',
          entityId: id,
          before: { status: c.status, day, countedPaise: c.countedPaise },
          after: { status: 'reopened', reason: body.reason },
        });
        for (const u of await approvers(tx, null)) await markReadByKey(tx, u, reviewKey(id));
        if (c.collectorId !== meta.actorId)
          await notify(tx, {
            userIds: [c.collectorId],
            type: 'fees.cash.reopened',
            title: `Your counter for ${showDay(day)} was reopened`,
            body: body.reason,
            link: `${PAGE}?day=${day}`,
            dedupeKey: `fees.cashclose.reopened:${id}`,
          });
      });
      changed();
      return this.view(who, day);
    },
  };
}
