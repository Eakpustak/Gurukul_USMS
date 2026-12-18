import {
  formatPaise,
  SERVICE_BOOK_PERMISSIONS as P,
  todayIst,
  type ServiceBook,
  type ServiceEntryInput,
  type ServiceEntryKind,
  type ServiceLine,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { salaryChanges } from '../../payroll/index.js';
import { allStaffCards, staffServiceFacts } from '../../staff/index.js';
import { serviceBookRepo as repo } from '../repo/service-book.repo.js';

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/**
 * Each staff member's service book (service-book.md §13): joining and relieving from the staff
 * record, salary changes from payroll, and lines the principal / office write; staff read their
 * own; disciplinary lines are the principal's alone; wrong lines are struck out, never deleted.
 */
export function serviceBookService(ctx: PlatformContext) {
  const db = ctx.db;

  async function book(
    who: Principal,
    by: { id: string } | { userId: string },
  ): Promise<ServiceBook> {
    const s = await staffServiceFacts(db, by);
    if (!s) throw errors.notFound('Staff member');
    const rows = await repo.entries(db, s.id);
    const names = await repo.userNames(db, [
      ...new Set(rows.flatMap((r) => [r.createdBy, r.struckBy].filter((x): x is string => !!x))),
    ]);
    const lines: ServiceLine[] = [];
    const fromRecord = (kind: 'joined' | 'left', onDate: string, title: string): ServiceLine => ({
      id: null,
      kind,
      onDate,
      title,
      details: null,
      orderRef: null,
      source: 'staff',
      writtenBy: null,
      writtenAt: null,
      struck: null,
    });
    lines.push(fromRecord('joined', s.joinedOn, `Joined as ${s.designation}`));
    if (ctx.registry.isEnabled('payroll')) {
      let before: number | null = null;
      for (const c of await salaryChanges(db, s.id)) {
        const change =
          before === null
            ? `Salary set at ${formatPaise(c.grossPaise)} a month`
            : c.grossPaise > before
              ? `Increment: ${formatPaise(before)} → ${formatPaise(c.grossPaise)} a month`
              : `Salary changed: ${formatPaise(before)} → ${formatPaise(c.grossPaise)} a month`;
        lines.push({
          ...fromRecord('joined', `${c.fromMonth}-01`, change),
          kind: 'salary',
          source: 'payroll',
          details: c.note,
        });
        before = c.grossPaise;
      }
    }
    for (const r of rows)
      lines.push({
        id: r.id,
        kind: r.kind as ServiceEntryKind,
        onDate: ymd(r.onDate),
        title: r.title,
        details: r.details,
        orderRef: r.orderRef,
        source: 'entry',
        writtenBy: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
        writtenAt: r.createdAt.toISOString(),
        struck: r.struckAt
          ? {
              by: r.struckBy ? (names.get(r.struckBy) ?? null) : null,
              at: r.struckAt.toISOString(),
              reason: r.struckReason ?? '',
            }
          : null,
      });
    if (s.leftOn) lines.push(fromRecord('left', s.leftOn, 'Relieved'));
    // Oldest first; on one day, the record's joining first and relieving last.
    const rank = (l: ServiceLine) => (l.kind === 'joined' ? 0 : l.kind === 'left' ? 2 : 1);
    lines.sort((a, b) => a.onDate.localeCompare(b.onDate) || rank(a) - rank(b));
    return {
      staff: {
        id: s.id,
        name: s.name,
        designation: s.designation,
        employeeCode: s.employeeCode,
        active: s.active,
        joinedOn: s.joinedOn,
        leftOn: s.leftOn,
        qualification: s.qualification,
      },
      lines,
      canWrite: who.permissions.has(P.write),
      canWriteDisciplinary: who.permissions.has(P.disciplinary),
    };
  }

  const mayWrite = (who: Principal, kind: string) => {
    if (kind === 'disciplinary' && !who.permissions.has(P.disciplinary))
      throw errors.forbidden(P.disciplinary);
  };

  return {
    async staff() {
      const [cards, counts] = await Promise.all([allStaffCards(db), repo.counts(db)]);
      return {
        data: cards.map((c) => ({
          id: c.id,
          name: c.name,
          designation: c.designation,
          employeeCode: c.employeeCode,
          active: c.active,
          entries: counts.get(c.id) ?? 0,
        })),
      };
    },
    book: (who: Principal, staffId: string) => book(who, { id: staffId }),
    async mine(who: Principal) {
      const b = await book(who, { userId: who.userId }).catch(() => {
        throw errors.notFound('Your staff record');
      });
      return { ...b, canWrite: false, canWriteDisciplinary: false };
    },

    async add(who: Principal, staffId: string, b: ServiceEntryInput, meta: AuditRequestMeta) {
      mayWrite(who, b.kind);
      const s = await staffServiceFacts(db, { id: staffId });
      if (!s) throw errors.notFound('Staff member');
      if (b.onDate > todayIst()) throw invalid('onDate', 'Can’t be in the future');
      const row = await db.$transaction(async (tx) => {
        const r = await repo.create(tx, {
          staffId,
          kind: b.kind,
          onDate: toDate(b.onDate),
          title: b.title.trim(),
          details: b.details?.trim() || null,
          orderRef: b.orderRef?.trim() || null,
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'service-book.entry.add',
          entity: 'sb_entry',
          entityId: r.id,
          // Disciplinary text stays out of the audit log; the book itself is the record.
          after: {
            staffId,
            kind: r.kind,
            onDate: b.onDate,
            title: r.kind === 'disciplinary' ? '(disciplinary)' : r.title,
          },
        });
        return r;
      });
      return { id: row.id };
    },

    async strike(who: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const r = await repo.find(db, id);
      if (!r) throw errors.notFound('Entry');
      mayWrite(who, r.kind);
      if (r.struckAt)
        throw new AppError('CONFLICT', 409, 'Already struck out.', { reason: 'struck' });
      await db.$transaction(async (tx) => {
        await repo.strike(tx, id, { struckBy: meta.actorId, struckReason: reason.trim() });
        await ctx.audit.record(tx, meta, {
          action: 'service-book.entry.strike',
          entity: 'sb_entry',
          entityId: id,
          before: { kind: r.kind },
          after: { struck: true, reason: reason.trim() },
        });
      });
      return { ok: true as const };
    },
  };
}
