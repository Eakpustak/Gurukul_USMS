import {
  LIBRARY_BOOKS_PERMISSIONS as P,
  LIBRARY_DEFAULT_SETTINGS,
  todayIst,
  type LibraryBorrower,
  type LibraryBorrowerCard,
  type LibraryBorrowerRef,
  type LibraryCopyLookup,
  type LibraryIssue,
  type LibraryLoan,
  type LibraryLoans,
  type LibrarySettings,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { schoolDays } from '../../core-settings/index.js';
import { findActiveStaff, staffCards } from '../../staff/index.js';
import { findActiveStudents, placements, studentWithGuardians } from '../../students/index.js';
import { libraryBooksRepo as repo } from '../repo/library-books.repo.js';
import { copyView } from './views.js';

type LoanRow = NonNullable<Awaited<ReturnType<typeof repo.loan>>>;

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * DAY));
const between = (from: string, to: string) =>
  Math.round((day(to).getTime() - day(from).getTime()) / DAY);

const conflict = (reason: string, detail: string, extra: Record<string, unknown> = {}) =>
  new AppError('CONFLICT', 409, detail, { reason, ...extra });

/** Loan rules, the issue desk, returns, renewals and the overdue list (slice 2). */
export function loansService(ctx: PlatformContext) {
  async function settings(): Promise<LibrarySettings> {
    const s = await repo.settings(ctx.db);
    return s
      ? {
          studentBooks: s.studentBooks,
          studentDays: s.studentDays,
          staffBooks: s.staffBooks,
          staffDays: s.staffDays,
          maxRenewals: s.maxRenewals,
        }
      : LIBRARY_DEFAULT_SETTINGS;
  }

  /** `days` after `from`, moved on to the next day the school is open (§13 (9)). */
  async function dueAfter(from: string, days: number) {
    const due = addDays(from, days);
    const open = await schoolDays(ctx.db, due, addDays(due, 30));
    return open[0] ?? due;
  }

  /** Borrower name cards for loans (students with their class now, staff with designation). */
  async function cards(rows: Array<{ studentId: string | null; staffId: string | null }>) {
    const studentIds = rows.flatMap((r) => (r.studentId ? [r.studentId] : []));
    const staffIds = rows.flatMap((r) => (r.staffId ? [r.staffId] : []));
    const [students, staff] = await Promise.all([
      placements(ctx.db, [...new Set(studentIds)]),
      staffCards(ctx.db, staffIds),
    ]);
    return (r: { studentId: string | null; staffId: string | null }): LibraryBorrowerCard => {
      if (r.studentId) {
        const p = students.get(r.studentId);
        return {
          kind: 'student',
          id: r.studentId,
          name: p?.name ?? 'Student',
          detail: p?.classLabel ? `${p.classLabel} ${p.sectionName ?? ''}`.trim() : null,
        };
      }
      const s = staff.get(r.staffId!);
      return {
        kind: 'staff',
        id: r.staffId!,
        name: s?.name ?? 'Staff',
        detail: s ? `${s.designation} · ${s.employeeCode}` : null,
      };
    };
  }

  async function views(rows: LoanRow[]): Promise<LibraryLoan[]> {
    const [card, rules] = await Promise.all([cards(rows), settings()]);
    const today = todayIst();
    return rows.map((r) => {
      const due = ymd(r.dueOn);
      const returned = r.returnedOn ? ymd(r.returnedOn) : null;
      const daysLate = Math.max(0, between(due, returned ?? today));
      return {
        id: r.id,
        copy: { id: r.copy.id, accessionNo: r.copy.accessionNo },
        book: { id: r.copy.title.id, title: r.copy.title.title, authors: r.copy.title.authors },
        borrower: card(r),
        issuedOn: ymd(r.issuedOn),
        dueOn: due,
        returnedOn: returned,
        renewals: r.renewals,
        daysLate,
        canRenew: !returned && daysLate === 0 && r.renewals < rules.maxRenewals,
      };
    });
  }

  async function loanView(id: string) {
    const r = await repo.loan(ctx.db, id);
    if (!r) throw errors.notFound('Loan');
    return (await views([r]))[0]!;
  }

  const svc = {
    async getSettings(who: Principal) {
      return { ...(await settings()), canManage: who.permissions.has(P.settingsManage) };
    },

    async saveSettings(who: Principal, body: LibrarySettings, meta: AuditRequestMeta) {
      const before = await settings();
      await ctx.db.$transaction(async (tx) => {
        await repo.saveSettings(tx, { ...body, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'library-books.settings.save',
          entity: 'lbk_settings',
          entityId: null,
          before,
          after: body,
        });
      });
      return svc.getSettings(who);
    },

    /** Students and staff by name, admission no. or employee code. */
    async findBorrowers(q: string) {
      const [students, staff] = await Promise.all([
        findActiveStudents(ctx.db, q, 8),
        findActiveStaff(ctx.db, q, 5),
      ]);
      return {
        data: [
          ...students.map((s): LibraryBorrowerCard => ({
            kind: 'student',
            id: s.studentId,
            name: s.name,
            detail: s.classLabel ? `${s.classLabel} ${s.sectionName ?? ''}`.trim() : null,
          })),
          ...staff.map((s): LibraryBorrowerCard => ({
            kind: 'staff',
            id: s.id,
            name: s.name,
            detail: `${s.designation} · ${s.employeeCode}`,
          })),
        ],
      };
    },

    /** A borrower with their books out (and the last few returned), limit and what blocks them. */
    async borrower(ref: LibraryBorrowerRef): Promise<LibraryBorrower> {
      const rules = await settings();
      let active: boolean;
      if (ref.kind === 'student') {
        const s = await studentWithGuardians(ctx.db, ref.id);
        if (!s) throw errors.notFound('Student');
        active = s.status === 'active';
      } else {
        const s = (await staffCards(ctx.db, [ref.id])).get(ref.id);
        if (!s) throw errors.notFound('Staff member');
        active = s.active;
      }
      const rows = await repo.loansOf(
        ctx.db,
        ref.kind === 'student' ? { studentId: ref.id } : { staffId: ref.id },
      );
      const loans = await views(rows);
      const card = (
        await cards([
          ref.kind === 'student'
            ? { studentId: ref.id, staffId: null }
            : { studentId: null, staffId: ref.id },
        ])
      )({
        studentId: ref.kind === 'student' ? ref.id : null,
        staffId: ref.kind === 'staff' ? ref.id : null,
      });
      const limit = ref.kind === 'student' ? rules.studentBooks : rules.staffBooks;
      const out = loans.filter((l) => !l.returnedOn);
      const late = out.filter((l) => l.daysLate > 0);
      const blocked = !active
        ? ref.kind === 'student'
          ? 'This student has left the school.'
          : 'This staff member has left.'
        : late.length
          ? `Has ${late.length === 1 ? 'an overdue book' : `${late.length} overdue books`}: return ${late.length === 1 ? 'it' : 'them'} first.`
          : out.length >= limit
            ? `Already has ${out.length} of ${limit} books.`
            : null;
      return {
        ...card,
        active,
        limit,
        days: ref.kind === 'student' ? rules.studentDays : rules.staffDays,
        loans,
        blocked,
      };
    },

    /** Issues the copy with this accession number; due after the borrower type's days. */
    async issue(body: LibraryIssue, meta: AuditRequestMeta) {
      const b = await svc.borrower(body.borrower);
      if (b.blocked) throw conflict('blocked', b.blocked);
      const copy = await repo.copyByAccession(ctx.db, body.accessionNo);
      if (!copy) throw errors.notFound(`Copy ${body.accessionNo}`);
      if (copy.status === 'issued') {
        const open = await repo.openLoanOfCopy(ctx.db, copy.id);
        const [v] = open ? await views([open]) : [];
        throw conflict(
          'issued',
          v
            ? `Copy ${copy.accessionNo} is out to ${v.borrower.name} until ${v.dueOn}. Take it back first.`
            : `Copy ${copy.accessionNo} is out.`,
          v ? { loanId: v.id } : {},
        );
      }
      if (copy.status !== 'available')
        throw conflict(
          copy.status,
          `Copy ${copy.accessionNo} is ${copy.status} and can’t be lent.`,
        );
      const today = todayIst();
      const dueOn = await dueAfter(today, b.days);
      const id = await ctx.db.$transaction(async (tx) => {
        if (
          !(await repo.moveCopy(tx, copy.id, 'available', {
            status: 'issued',
            updatedBy: meta.actorId,
          }))
        )
          throw conflict('issued', `Copy ${copy.accessionNo} was just lent; reload.`);
        const l = await repo.createLoan(tx, {
          copyId: copy.id,
          borrowerKind: b.kind,
          studentId: b.kind === 'student' ? b.id : null,
          staffId: b.kind === 'staff' ? b.id : null,
          issuedOn: day(today),
          dueOn: day(dueOn),
          issuedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'library-books.loan.issue',
          entity: 'lbk_loan',
          entityId: l.id,
          after: { accessionNo: copy.accessionNo, borrower: b.kind, borrowerId: b.id, dueOn },
        });
        return l.id;
      });
      return loanView(id);
    },

    /** Takes a book back today; the days late are shown (fines arrive with slice 3). */
    async return(id: string, meta: AuditRequestMeta) {
      const l = await repo.loan(ctx.db, id);
      if (!l) throw errors.notFound('Loan');
      if (l.returnedOn) throw conflict('returned', 'This book was already returned.');
      const today = todayIst();
      await ctx.db.$transaction(async (tx) => {
        if (
          !(await repo.updateOpenLoan(tx, id, { returnedOn: day(today), returnedBy: meta.actorId }))
        )
          throw conflict('returned', 'This book was already returned.');
        await repo.moveCopy(tx, l.copyId, 'issued', {
          status: 'available',
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'library-books.loan.return',
          entity: 'lbk_loan',
          entityId: id,
          after: {
            accessionNo: l.copy.accessionNo,
            daysLate: Math.max(0, between(ymd(l.dueOn), today)),
          },
        });
      });
      return loanView(id);
    },

    /** One more loan period from today, if not overdue and renewals are left. */
    async renew(id: string, meta: AuditRequestMeta) {
      const [v] = await views([(await repo.loan(ctx.db, id)) ?? throwNotFound()]);
      if (v!.returnedOn) throw conflict('returned', 'This book was already returned.');
      if (v!.daysLate > 0)
        throw conflict('overdue', 'An overdue book can’t be renewed: take it back first.');
      if (!v!.canRenew) throw conflict('renewals', 'No renewals left for this book.');
      const rules = await settings();
      const dueOn = await dueAfter(
        todayIst(),
        v!.borrower.kind === 'student' ? rules.studentDays : rules.staffDays,
      );
      await ctx.db.$transaction(async (tx) => {
        if (!(await repo.updateOpenLoan(tx, id, { dueOn: day(dueOn), renewals: { increment: 1 } })))
          throw conflict('returned', 'This book was already returned.');
        await ctx.audit.record(tx, meta, {
          action: 'library-books.loan.renew',
          entity: 'lbk_loan',
          entityId: id,
          before: { dueOn: v!.dueOn },
          after: { accessionNo: v!.copy.accessionNo, dueOn },
        });
      });
      return loanView(id);
    },

    async list(q: {
      view: 'out' | 'overdue' | 'returned';
      page: number;
      pageSize: number;
    }): Promise<LibraryLoans> {
      const today = day(todayIst());
      const [[rows, total], [out, overdue]] = await Promise.all([
        repo.loans(ctx.db, q.view, today, (q.page - 1) * q.pageSize, q.pageSize),
        repo.loanCounts(ctx.db, today),
      ]);
      return {
        data: await views(rows),
        total,
        page: q.page,
        pageSize: q.pageSize,
        counts: { out, overdue },
      };
    },

    /** The desk: a copy by its accession number, with who has it. */
    async lookup(accessionNo: number): Promise<LibraryCopyLookup> {
      const c = await repo.copyByAccession(ctx.db, accessionNo);
      if (!c) throw errors.notFound(`Copy ${accessionNo}`);
      const open = await repo.openLoanOfCopy(ctx.db, c.id);
      const loan = open ? (await views([open]))[0]! : null;
      return {
        copy: copyView(
          c,
          loan
            ? {
                id: loan.id,
                borrower: loan.borrower.name,
                dueOn: loan.dueOn,
                overdue: loan.daysLate > 0,
              }
            : null,
        ),
        book: { id: c.title.id, title: c.title.title, authors: c.title.authors },
        loan,
      };
    },

    /** Who has each of these copies (for the book page), keyed by copy id. */
    async openLoans(copyIds: string[]) {
      const rows = await repo.openLoansOfCopies(ctx.db, copyIds);
      const v = await views(rows);
      return new Map(
        v.map((l) => [
          l.copy.id,
          { id: l.id, borrower: l.borrower.name, dueOn: l.dueOn, overdue: l.daysLate > 0 },
        ]),
      );
    },
  };
  return svc;
}

function throwNotFound(): never {
  throw errors.notFound('Loan');
}
