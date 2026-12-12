import { createHash } from 'node:crypto';
import {
  BANK_SUGGEST_DAYS,
  FEES_PERMISSIONS,
  PAYMENT_MODE_LABEL,
  formatPaise,
  todayIst,
  type BankItemExplainSchema,
  type BankItemKind,
  type BankLineStatus,
  type BankMatchSchema,
  type BankUploadResult,
  type BankView,
  type PaymentMode,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { readSheet } from '../../../platform/sheets.js';
import { studentsInYear } from '../../students/index.js';
import { mentions, readStatement } from '../integrations/bank-statement.js';
import { bankRepo } from '../repo/bank.repo.js';
import { concessionRepo } from '../repo/concession.repo.js';

type Match = z.output<typeof BankMatchSchema>;
type ItemExplain = z.output<typeof BankItemExplainSchema>;
type Item = BankView['expected'][number];

const MAX_BYTES = 2 * 1024 * 1024;
const LINES_SHOWN = 500;
const STATEMENTS_SHOWN = 20;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const istStart = (iso: string) => new Date(`${iso}T00:00:00+05:30`);
const addDays = (iso: string, n: number) => {
  const d = asDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};
const dayDiff = (a: string, b: string) =>
  Math.abs(asDate(a).getTime() - asDate(b).getTime()) / 86_400_000;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
/** Online and card money may arrive in batches, less the gateway's / bank's charges. */
const BATCH_MODES = new Set(['online', 'card']);
/** Most a batch may be short by (charges), as a share of what it paid. */
const BANK_MAX_CHARGES = 0.05;

/**
 * Bank reconciliation (fees slice 17; rules in fees.md §13). The accountant uploads the
 * school's bank statement (CSV / Excel export; only credits are kept, the same credit on two
 * downloads once). Receipts by UPI, card, transfer, cheque and online, and cash "Banked" on the
 * day books, dated within the statements' period, are expected on it. A line whose reference and
 * amount equal exactly one expected item is matched automatically; the accountant matches the
 * rest (several receipts per line for batches; online / card batches may be short by the
 * charges) or explains lines and items with a note. Nothing here changes what students owe.
 */
export function bankService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  /** Every receipt / deposit in the period, labelled, with whether it is matched or explained. */
  async function items(period: { from: string; to: string }) {
    const [receipts, deposits, taken] = await Promise.all([
      bankRepo.receiptsBetween(ctx.db, istStart(period.from), istStart(addDays(period.to, 1))),
      bankRepo.depositsBetween(ctx.db, asDate(period.from), asDate(period.to)),
      bankRepo.taken(ctx.db),
    ]);
    return { all: await label(receipts, deposits), taken };
  }

  async function label(
    receipts: Awaited<ReturnType<typeof bankRepo.receiptsBetween>>,
    deposits: Awaited<ReturnType<typeof bankRepo.depositsBetween>>,
  ) {
    const byYear = new Map<string, string[]>();
    for (const r of receipts)
      if (r.studentId)
        byYear.set(r.academicYearId, [...(byYear.get(r.academicYearId) ?? []), r.studentId]);
    const students = new Map<string, string>();
    for (const [yearId, ids] of byYear)
      for (const [id, s] of await studentsInYear(ctx.db, ids, yearId)) students.set(id, s.name);
    const names = await concessionRepo.names(
      ctx.db,
      deposits.map((d) => d.collectorId),
    );
    const out: Array<Omit<Item, 'status' | 'note'> & { reference: string | null }> = [
      ...receipts.map((r) => ({
        kind: 'receipt' as const,
        id: r.id,
        date: ymd(new Date(r.paidAt!.getTime() + 5.5 * 3_600_000)),
        amountPaise: r.amountPaise + r.feePaise,
        mode: r.mode,
        label: `${r.receiptNo} · ${r.studentId ? (students.get(r.studentId) ?? 'Student') : (r.forText ?? 'Admission form')} · ${PAYMENT_MODE_LABEL[r.mode as PaymentMode]}`,
        reference: r.reference,
      })),
      ...deposits.map((d) => ({
        kind: 'cash_deposit' as const,
        id: d.id,
        date: ymd(d.day),
        amountPaise: d.amountPaise,
        mode: 'cash_deposit',
        label: `Cash banked by ${names.get(d.collectorId) ?? 'a collector'} · ${d.note}`,
        reference: d.note,
      })),
    ];
    return out;
  }

  const strip = <T extends { reference: string | null }>({ reference: _r, ...rest }: T) => rest;

  /** Match unmatched lines whose reference and amount equal exactly one free item. */
  async function autoMatch(actorId: string | null) {
    const period = await bankRepo.period(ctx.db);
    if (!period) return 0;
    const { all, taken } = await items({ from: ymd(period.from), to: ymd(period.to) });
    const free = all.filter((i) => !taken.matched.has(i.id) && !taken.explained.has(i.id));
    let n = 0;
    for (const line of await bankRepo.unmatchedLines(ctx.db)) {
      const text = { narration: line.narration, reference: line.reference };
      const hits = free.filter(
        (i) =>
          i.amountPaise === line.amountPaise && i.mode !== 'online' && mentions(text, i.reference),
      );
      if (hits.length !== 1) continue;
      const hit = hits[0]!;
      try {
        await ctx.db.$transaction((tx) =>
          bankRepo.match(
            tx,
            line.id,
            [
              {
                paymentId: hit.kind === 'receipt' ? hit.id : null,
                cashOutId: hit.kind === 'cash_deposit' ? hit.id : null,
                amountPaise: hit.amountPaise,
              },
            ],
            { chargesPaise: 0, autoMatched: true, resolvedBy: actorId },
          ),
        );
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        continue;
      }
      free.splice(free.indexOf(hit), 1);
      n++;
    }
    if (n) changed();
    return n;
  }

  return {
    async view(who: Principal, status: BankLineStatus | 'all' = 'unmatched'): Promise<BankView> {
      const p = await bankRepo.period(ctx.db);
      const period = p ? { from: ymd(p.from), to: ymd(p.to) } : null;
      const { all, taken } = period
        ? await items(period)
        : { all: [], taken: { matched: new Set<string>(), explained: new Map<string, string>() } };
      const lines = await bankRepo.lines(
        ctx.db,
        status === 'all' ? undefined : status,
        LINES_SHOWN,
      );
      // Matched items may lie outside the period (matched by hand): label those too.
      const known = new Map(all.map((i) => [i.id, i]));
      const missingIds = lines
        .flatMap((l) => l.matches)
        .filter((m) => !known.has(m.paymentId ?? m.cashOutId!));
      if (missingIds.length) {
        const extra = await label(
          (await bankRepo.receiptsByIds(
            ctx.db,
            missingIds.flatMap((m) => (m.paymentId ? [m.paymentId] : [])),
          )) as never,
          await bankRepo.depositsByIds(
            ctx.db,
            missingIds.flatMap((m) => (m.cashOutId ? [m.cashOutId] : [])),
          ),
        );
        for (const i of extra) known.set(i.id, i);
      }
      const free = all.filter((i) => !taken.matched.has(i.id) && !taken.explained.has(i.id));
      const names = await concessionRepo.names(
        ctx.db,
        lines.map((l) => l.resolvedBy),
      );
      const counts = Object.fromEntries(
        (await bankRepo.counts(ctx.db)).map((c) => [c.status, c._count._all]),
      );
      return {
        period,
        statements: await Promise.all(
          (await bankRepo.statements(ctx.db, STATEMENTS_SHOWN)).map(async (s) => ({
            id: s.id,
            fileName: s.fileName,
            fromDate: ymd(s.fromDate),
            toDate: ymd(s.toDate),
            added: s.added,
            duplicates: s.duplicates,
            uploadedBy: s.uploadedBy
              ? ((await concessionRepo.names(ctx.db, [s.uploadedBy])).get(s.uploadedBy) ?? null)
              : null,
            createdAt: s.createdAt.toISOString(),
          })),
        ),
        lines: lines.map((l) => {
          const date = ymd(l.valueDate);
          return {
            id: l.id,
            date,
            amountPaise: l.amountPaise,
            narration: l.narration,
            reference: l.reference,
            status: l.status as BankLineStatus,
            chargesPaise: l.chargesPaise,
            note: l.note,
            autoMatched: l.autoMatched,
            resolvedBy: l.resolvedBy ? (names.get(l.resolvedBy) ?? null) : null,
            resolvedAt: l.resolvedAt?.toISOString() ?? null,
            matches: l.matches.flatMap((m) => {
              const i = known.get(m.paymentId ?? m.cashOutId!);
              return i ? [strip(i)] : [];
            }),
            suggestions:
              l.status === 'unmatched'
                ? free
                    .filter(
                      (i) =>
                        i.amountPaise === l.amountPaise &&
                        dayDiff(i.date, date) <= BANK_SUGGEST_DAYS,
                    )
                    .sort((a, b) => dayDiff(a.date, date) - dayDiff(b.date, date))
                    .slice(0, 5)
                    .map(strip)
                : [],
          };
        }),
        expected: all
          .filter((i) => !taken.matched.has(i.id))
          .map((i) => ({
            ...strip(i),
            status: taken.explained.has(i.id) ? ('explained' as const) : ('unmatched' as const),
            note: taken.explained.get(i.id) ?? null,
          }))
          .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label)),
        counts: {
          unmatched: counts.unmatched ?? 0,
          matched: counts.matched ?? 0,
          explained: counts.explained ?? 0,
          missing: free.length,
        },
        canResolve: scopeFor(who, FEES_PERMISSIONS.reconciliationResolve) !== null,
      };
    },

    /** Upload a statement: keep its credits (once each), then match what can be matched. */
    async upload(
      fileName: string,
      base64: string,
      meta: AuditRequestMeta,
    ): Promise<BankUploadResult> {
      const buf = Buffer.from(base64, 'base64');
      const sha = createHash('sha256').update(buf).digest('hex');
      if (await bankRepo.statementBySha(ctx.db, sha))
        throw errors.conflict('This statement file was uploaded before.');
      const grid = await readSheet(fileName, buf, { maxBytes: MAX_BYTES });
      const { credits, skipped } = readStatement(grid.rows);
      if (!credits.length) throw invalid('file', 'No credits (money in) found in this statement.');
      if (credits.some((c) => c.date > todayIst()))
        throw invalid('file', 'The statement has dates in the future. Check the file.');
      const dates = credits.map((c) => c.date).sort();
      const res = await ctx.db.$transaction(async (tx) => {
        const r = await bankRepo.addStatement(tx, {
          fileName,
          fileSha256: sha,
          fromDate: asDate(dates[0]!),
          toDate: asDate(dates.at(-1)!),
          uploadedBy: meta.actorId,
          lines: credits.map((c) => ({
            row: c.row,
            valueDate: asDate(c.date),
            amountPaise: c.amountPaise,
            narration: c.narration,
            reference: c.reference,
            dedupeKey: `${c.date}|${c.amountPaise}|${c.narration}|${c.reference}`,
          })),
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.bank.upload',
          entity: 'fee_bank_statement',
          after: { fileName, from: dates[0], to: dates.at(-1), ...r, skipped },
        });
        return r;
      });
      const autoMatched = await autoMatch(meta.actorId);
      changed();
      return { ...res, skipped, autoMatched };
    },

    /** Try automatic matching again (e.g. after cheques cleared). */
    async rematch(meta: AuditRequestMeta) {
      return { autoMatched: await autoMatch(meta.actorId) };
    },

    /**
     * Match a line to what it paid. The amounts must add up to the line exactly, except online
     * and card batches, which may be short by the charges kept back.
     */
    async match(lineId: string, body: Match, meta: AuditRequestMeta) {
      const line = await bankRepo.line(ctx.db, lineId);
      if (!line) throw errors.notFound('Statement line');
      if (line.status !== 'unmatched')
        throw errors.conflict('This line is already matched or explained.');
      const ids = (k: BankItemKind) => body.items.filter((i) => i.kind === k).map((i) => i.id);
      const receipts = await bankRepo.receiptsByIds(ctx.db, ids('receipt'));
      const deposits = await bankRepo.depositsByIds(ctx.db, ids('cash_deposit'));
      if (receipts.length + deposits.length !== new Set(body.items.map((i) => i.id)).size)
        throw invalid('items', 'Something chosen no longer exists.');
      if (
        receipts.some(
          (r) =>
            r.status !== 'paid' ||
            !['upi', 'card', 'bank_transfer', 'cheque', 'online'].includes(r.mode),
        )
      )
        throw invalid(
          'items',
          'Only paid UPI, card, transfer, cheque and online receipts reach the bank.',
        );
      if (deposits.some((d) => d.kind !== 'bank_deposit'))
        throw invalid('items', 'Only cash banked from a day book reaches the bank.');
      const rows = [
        ...receipts.map((r) => ({
          paymentId: r.id,
          cashOutId: null,
          amountPaise: r.amountPaise + r.feePaise,
          mode: r.mode,
        })),
        ...deposits.map((d) => ({
          paymentId: null,
          cashOutId: d.id,
          amountPaise: d.amountPaise,
          mode: 'cash_deposit',
        })),
      ];
      const total = rows.reduce((t, r) => t + r.amountPaise, 0);
      const batch = rows.every((r) => BATCH_MODES.has(r.mode));
      // A batch may be short by charges, up to BANK_MAX_CHARGES of what it paid (MDR / gateway
      // fees are ~2–3 %); anything else must add up exactly.
      const short = total - line.amountPaise;
      const chargesOk = batch && short > 0 && short <= Math.floor(total * BANK_MAX_CHARGES);
      if (short !== 0 && !chargesOk)
        throw invalid(
          'items',
          `These add up to ${formatPaise(total)}; the line is ${formatPaise(line.amountPaise)}.`,
        );
      const chargesPaise = total - line.amountPaise;
      try {
        await ctx.db.$transaction(async (tx) => {
          await bankRepo.match(
            tx,
            lineId,
            rows.map(({ mode: _m, ...r }) => r),
            { chargesPaise, autoMatched: false, resolvedBy: meta.actorId },
          );
          await ctx.audit.record(tx, meta, {
            action: 'fees.bank.match',
            entity: 'fee_bank_line',
            entityId: lineId,
            after: { items: body.items, amountPaise: line.amountPaise, chargesPaise },
          });
        });
      } catch (e) {
        if (isUniqueViolation(e))
          throw errors.conflict('Something chosen is already matched to another line.');
        throw e;
      }
      changed();
      return { ok: true };
    },

    /** Undo a match or an explanation: the line is unmatched again. */
    async reopen(lineId: string, meta: AuditRequestMeta) {
      const line = await bankRepo.line(ctx.db, lineId);
      if (!line) throw errors.notFound('Statement line');
      if (line.status === 'unmatched') throw errors.conflict('This line is already unmatched.');
      await ctx.db.$transaction(async (tx) => {
        await bankRepo.reopen(tx, lineId);
        await ctx.audit.record(tx, meta, {
          action: 'fees.bank.reopen',
          entity: 'fee_bank_line',
          entityId: lineId,
          before: {
            status: line.status,
            note: line.note,
            items: line.matches.map((m) => m.paymentId ?? m.cashOutId),
          },
        });
      });
      changed();
      return { ok: true };
    },

    /** A credit that isn't fee money (donation, interest, refund back…). */
    async explainLine(lineId: string, note: string, meta: AuditRequestMeta) {
      await ctx.db.$transaction(async (tx) => {
        if (!(await bankRepo.explainLine(tx, lineId, note, meta.actorId)))
          throw errors.conflict('Only an unmatched line can be explained.');
        await ctx.audit.record(tx, meta, {
          action: 'fees.bank.explain',
          entity: 'fee_bank_line',
          entityId: lineId,
          after: { note },
        });
      });
      changed();
      return { ok: true };
    },

    /** A receipt or deposit that will never show on the statement, with the reason. */
    async explainItem(body: ItemExplain, meta: AuditRequestMeta) {
      const exists =
        body.kind === 'receipt'
          ? (await bankRepo.receiptsByIds(ctx.db, [body.id])).length
          : (await bankRepo.depositsByIds(ctx.db, [body.id])).length;
      if (!exists) throw errors.notFound(body.kind === 'receipt' ? 'Receipt' : 'Deposit');
      const { matched, explained } = await bankRepo.taken(ctx.db);
      if (matched.has(body.id) || explained.has(body.id))
        throw errors.conflict('This is already matched or explained.');
      try {
        await ctx.db.$transaction(async (tx) => {
          await bankRepo.explainItem(tx, {
            paymentId: body.kind === 'receipt' ? body.id : null,
            cashOutId: body.kind === 'cash_deposit' ? body.id : null,
            note: body.note,
            createdBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'fees.bank.explain_item',
            entity: body.kind === 'receipt' ? 'fee_payment' : 'fee_cash_out',
            entityId: body.id,
            after: { note: body.note },
          });
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw errors.conflict('This is already explained.');
        throw e;
      }
      changed();
      return { ok: true };
    },
  };
}
