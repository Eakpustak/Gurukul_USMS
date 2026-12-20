import type { Db, Prisma } from '../../../platform/db/index.js';
import { isbnForms, normaliseIsbn } from '@usms/shared';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Prisma.TransactionClient;
/** Copies still in the library's stock (not lost or withdrawn). */
const IN_STOCK = ['available', 'issued'];

/** Prisma queries for the library books tables (`lbk_*`). */
export const libraryBooksRepo = {
  titleWhere(q?: string): Prisma.LibraryBookTitleWhereInput {
    if (!q) return {};
    const or: Prisma.LibraryBookTitleWhereInput[] = [
      { title: { contains: q, mode: 'insensitive' } },
      { authors: { contains: q, mode: 'insensitive' } },
      { subject: { contains: q, mode: 'insensitive' } },
      { callNumber: { contains: q, mode: 'insensitive' } },
    ];
    const isbn = q.replace(/[\s-]/g, '').toUpperCase();
    if (/^\d{5,12}[\dX]?$/.test(isbn)) or.push({ isbn: { contains: isbn } });
    const full = normaliseIsbn(q);
    if (full) or.push({ isbn: { in: isbnForms(full) } });
    const n = Number(q.replace(/^#/, ''));
    if (Number.isInteger(n) && n > 0 && n <= 9_999_999)
      or.push({ copies: { some: { accessionNo: n } } });
    return { OR: or };
  },
  titles(db: Q, q: string | undefined, skip: number, take: number) {
    const where = this.titleWhere(q);
    return Promise.all([
      db.libraryBookTitle.findMany({
        where,
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      db.libraryBookTitle.count({ where }),
    ]);
  },
  title(db: Q, id: string) {
    return db.libraryBookTitle.findUnique({ where: { id } });
  },
  /** The book with this ISBN in either of its lengths. */
  byAnyIsbn(db: Q, isbn: string) {
    return db.libraryBookTitle.findFirst({ where: { isbn: { in: isbnForms(isbn) } } });
  },
  byIsbn(db: Q, isbn: string) {
    return db.libraryBookTitle.findFirst({ where: { isbn } });
  },
  /** Copies and copies on the shelf per title. */
  async counts(db: Q, titleIds: string[]) {
    const rows = await db.libraryBookCopy.groupBy({
      by: ['titleId', 'status'],
      where: { titleId: { in: titleIds }, status: { in: IN_STOCK } },
      _count: { _all: true },
    });
    const out = new Map<string, { copies: number; available: number }>();
    for (const r of rows) {
      const c = out.get(r.titleId) ?? { copies: 0, available: 0 };
      c.copies += r._count._all;
      if (r.status === 'available') c.available += r._count._all;
      out.set(r.titleId, c);
    }
    return out;
  },
  async totals(db: Q) {
    const [titles, copies, available] = await Promise.all([
      db.libraryBookTitle.count(),
      db.libraryBookCopy.count({ where: { status: { in: IN_STOCK } } }),
      db.libraryBookCopy.count({ where: { status: 'available' } }),
    ]);
    return { titles, copies, available };
  },
  copiesOf(db: Q, titleId: string) {
    return db.libraryBookCopy.findMany({ where: { titleId }, orderBy: { accessionNo: 'asc' } });
  },
  copy(db: Q, id: string) {
    return db.libraryBookCopy.findUnique({ where: { id } });
  },
  async nextAccessionNo(db: Q) {
    const top = await db.libraryBookCopy.aggregate({ _max: { accessionNo: true } });
    return (top._max.accessionNo ?? 0) + 1;
  },
  /** Serialises accession numbering per school; call inside the transaction. */
  async lockNumbering(tx: Q) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lbk:' || app_school_id()::text))`;
  },
  async taken(db: Q, from: number, to: number) {
    const rows = await db.libraryBookCopy.findMany({
      where: { accessionNo: { gte: from, lte: to } },
      select: { accessionNo: true },
      orderBy: { accessionNo: 'asc' },
    });
    return rows.map((r) => r.accessionNo);
  },
  createCopies(tx: Q, data: Prisma.LibraryBookCopyCreateManyInput[]) {
    return tx.libraryBookCopy.createMany({ data });
  },
  createTitle(tx: Q, data: Prisma.LibraryBookTitleUncheckedCreateInput) {
    return tx.libraryBookTitle.create({ data });
  },
  updateTitle(tx: Q, id: string, data: Prisma.LibraryBookTitleUncheckedUpdateInput) {
    return tx.libraryBookTitle.update({ where: { id }, data });
  },
  updateCopy(tx: Q, id: string, data: Prisma.LibraryBookCopyUncheckedUpdateInput) {
    return tx.libraryBookCopy.update({ where: { id }, data });
  },
  /** Changes a copy only while it has `status`; false if it moved on. */
  async moveCopy(
    tx: Q,
    id: string,
    status: string,
    data: Prisma.LibraryBookCopyUncheckedUpdateInput,
  ) {
    const r = await tx.libraryBookCopy.updateMany({ where: { id, status }, data });
    return r.count === 1;
  },

  // ---------- Slice 2: loan rules and loans ----------
  settings(db: Q) {
    return db.librarySettings.findFirst();
  },
  saveSettings(tx: Q, data: Omit<Prisma.LibrarySettingsUncheckedCreateInput, 'schoolId'>) {
    return tx.librarySettings.upsert({
      where: { schoolId: tenant.requireSchoolId() },
      create: data,
      update: data,
    });
  },
  copyByAccession(db: Q, accessionNo: number) {
    return db.libraryBookCopy.findFirst({ where: { accessionNo }, include: { title: true } });
  },
  /** Copies in stock of the book with this ISBN, in either of its lengths. */
  copiesByIsbn(db: Q, isbn: string) {
    return db.libraryBookCopy.findMany({
      where: { status: { in: IN_STOCK }, title: { isbn: { in: isbnForms(isbn) } } },
      include: { title: true },
      orderBy: { accessionNo: 'asc' },
    });
  },
  labels(
    db: Q,
    f: { from?: number; to?: number; titleId?: string; noIsbn: boolean },
    take: number,
  ) {
    return db.libraryBookCopy.findMany({
      where: {
        status: { in: IN_STOCK },
        accessionNo: { gte: f.from, lte: f.to },
        titleId: f.titleId,
        ...(f.noIsbn ? { title: { isbn: null } } : {}),
      },
      select: { accessionNo: true, title: { select: { title: true } } },
      orderBy: { accessionNo: 'asc' },
      take,
    });
  },
  loan(db: Q, id: string) {
    return db.libraryLoan.findUnique({ where: { id }, include: loanInclude });
  },
  openLoanOfCopy(db: Q, copyId: string) {
    return db.libraryLoan.findFirst({
      where: { copyId, returnedOn: null },
      include: loanInclude,
    });
  },
  openLoansOfCopies(db: Q, copyIds: string[]) {
    return db.libraryLoan.findMany({
      where: { copyId: { in: copyIds }, returnedOn: null },
      include: loanInclude,
    });
  },
  /** A borrower's open loans, and their last 10 returned ones. */
  async loansOf(db: Q, who: { studentId: string } | { staffId: string }) {
    const [open, past] = await Promise.all([
      db.libraryLoan.findMany({
        where: { ...who, returnedOn: null },
        include: loanInclude,
        orderBy: { dueOn: 'asc' },
      }),
      db.libraryLoan.findMany({
        where: { ...who, returnedOn: { not: null } },
        include: loanInclude,
        orderBy: [{ returnedOn: 'desc' }, { createdAt: 'desc' }],
        take: 10,
      }),
    ]);
    return [...open, ...past];
  },
  loanWhere(view: 'out' | 'overdue' | 'returned', today: Date): Prisma.LibraryLoanWhereInput {
    if (view === 'returned') return { returnedOn: { not: null } };
    if (view === 'overdue') return { returnedOn: null, dueOn: { lt: today } };
    return { returnedOn: null };
  },
  loans(db: Q, view: 'out' | 'overdue' | 'returned', today: Date, skip: number, take: number) {
    const where = this.loanWhere(view, today);
    return Promise.all([
      db.libraryLoan.findMany({
        where,
        include: loanInclude,
        orderBy:
          view === 'returned'
            ? [{ returnedOn: 'desc' }, { updatedAt: 'desc' }]
            : [{ dueOn: 'asc' }, { createdAt: 'asc' }],
        skip,
        take,
      }),
      db.libraryLoan.count({ where }),
    ]);
  },
  loanCounts(db: Q, today: Date) {
    return Promise.all([
      db.libraryLoan.count({ where: this.loanWhere('out', today) }),
      db.libraryLoan.count({ where: this.loanWhere('overdue', today) }),
    ]);
  },
  createLoan(tx: Q, data: Prisma.LibraryLoanUncheckedCreateInput) {
    return tx.libraryLoan.create({ data });
  },
  /** Changes an open loan only; false if it was already returned. */
  async updateOpenLoan(tx: Q, id: string, data: Prisma.LibraryLoanUncheckedUpdateInput) {
    const r = await tx.libraryLoan.updateMany({ where: { id, returnedOn: null }, data });
    return r.count === 1;
  },

  // ---------- slice 5 ----------
  /** A child's loans out, and those closed since `since` (newest first, up to 5). */
  async childLoans(db: Q, studentId: string, since: Date) {
    const [out, recent] = await Promise.all([
      db.libraryLoan.findMany({
        where: { studentId, returnedOn: null },
        include: loanInclude,
        orderBy: { dueOn: 'asc' },
      }),
      db.libraryLoan.findMany({
        where: { studentId, returnedOn: { gte: since } },
        include: loanInclude,
        orderBy: [{ returnedOn: 'desc' }, { id: 'desc' }],
        take: 5,
      }),
    ]);
    return { out, recent };
  },
  /** Loans still out whose due date is before `today`. */
  overdueOpen(db: Q, today: Date) {
    return db.libraryLoan.findMany({
      where: { returnedOn: null, dueOn: { lt: today } },
      include: loanInclude,
      orderBy: { dueOn: 'asc' },
    });
  },
  /** Which of these accession numbers are taken. */
  async takenIn(db: Q, nos: number[]) {
    if (!nos.length) return new Set<number>();
    const rows = await db.libraryBookCopy.findMany({
      where: { accessionNo: { in: nos } },
      select: { accessionNo: true },
    });
    return new Set(rows.map((r) => r.accessionNo));
  },
  /** Titles with these ISBNs or exact titles (case aside), to add imported copies to. */
  titlesMatching(db: Q, isbns: string[], names: string[]) {
    if (!isbns.length && !names.length) return Promise.resolve([]);
    return db.libraryBookTitle.findMany({
      where: {
        OR: [
          ...(isbns.length ? [{ isbn: { in: isbns } }] : []),
          ...names.map((n) => ({ title: { equals: n, mode: 'insensitive' as const } })),
        ],
      },
      select: { id: true, title: true, authors: true, isbn: true },
    });
  },
};

const loanInclude = {
  copy: {
    select: {
      id: true,
      accessionNo: true,
      pricePaise: true,
      title: { select: { id: true, title: true, authors: true } },
    },
  },
} as const;
