import {
  ACCESSION_MAX,
  formatPaise,
  normaliseIsbn,
  parseRupees,
  todayIst,
  type ChildBook,
  type ChildBooks,
  type ImportIssue,
  type ImportRowOutcome,
  type LibrarySettings,
  familyLink,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import type { StoredRows } from '../../../platform/imports.js';
import { errors } from '../../../platform/errors/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { staffUserIds } from '../../staff/index.js';
import { isGuardianOf, parentLogins } from '../../students/index.js';
import { libraryBooksRepo as repo } from '../repo/library-books.repo.js';
import { fineFor, loansService } from './loans.service.js';

/** Daily overdue reminders (09:00 IST): the first day late, then once a week. */
export const OVERDUE_JOB = 'library-books.overdue';

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const between = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / 86_400_000);
const cell = (v: string | undefined) => (v ?? '').trim().replace(/\s+/g, ' ');
const key = (title: string, authors: string) => `${title.toLowerCase()}|${authors.toLowerCase()}`;

interface ImportBook {
  row: number;
  accessionNo: number | null;
  title: string;
  authors: string | null;
  publisher: string | null;
  year: number | null;
  isbn: string | null;
  subject: string | null;
  callNumber: string | null;
  shelf: string | null;
  pricePaise: number | null;
  /** Existing title to add the copy to. */
  titleId: string | null;
}

/** Library books slice 5: parent card, overdue reminders, and old stock through Data tools. */
export function extrasService(ctx: PlatformContext) {
  const loans = loansService(ctx);

  async function plan(rows: StoredRows, onDuplicate: 'skip' | 'reject') {
    const thisYear = Number(todayIst().slice(0, 4));
    const parsed = rows.map((r) => {
      const issues: ImportIssue[] = [];
      const issue = (column: string | null, code: string, message: string) =>
        issues.push({ row: r.row, column, code, message });
      const raw = r.raw;
      const title = cell(raw.title).slice(0, 400);
      if (!title) issue('Title', 'required', 'Enter the title');
      else if (title.length > 200) issue('Title', 'too_long', 'Up to 200 characters');
      const text = (k: string, header: string, max: number) => {
        const v = cell(raw[k]);
        if (v.length > max) issue(header, 'too_long', `Up to ${max} characters`);
        return v || null;
      };
      const authors = text('authors', 'Author', 200);
      const publisher = text('publisher', 'Publisher', 120);
      const subject = text('subject', 'Subject', 60);
      const callNumber = text('call_number', 'Call No', 30);
      const shelf = text('shelf', 'Shelf', 40);
      let accessionNo: number | null = null;
      const acc = cell(raw.accession_no);
      if (acc) {
        accessionNo = /^\d{1,7}$/.test(acc) ? Number(acc) : NaN;
        if (!Number.isInteger(accessionNo) || accessionNo < 1 || accessionNo > ACCESSION_MAX) {
          issue('Accession No', 'invalid', `A whole number from 1 to ${ACCESSION_MAX}`);
          accessionNo = null;
        }
      }
      let year: number | null = null;
      const y = cell(raw.year);
      if (y) {
        year = /^\d{4}$/.test(y) ? Number(y) : NaN;
        if (!Number.isInteger(year) || year < 1800 || year > thisYear + 1) {
          issue('Year', 'invalid', 'Year looks wrong');
          year = null;
        }
      }
      let isbn: string | null = null;
      const i = cell(raw.isbn);
      if (i) {
        isbn = normaliseIsbn(i);
        if (!isbn) issue('ISBN', 'invalid', 'Not a valid ISBN-10 or ISBN-13');
      }
      let pricePaise: number | null = null;
      const p = cell(raw.price);
      if (p) {
        pricePaise = parseRupees(p);
        if (pricePaise === null || pricePaise > 10_000_000) {
          issue('Price', 'invalid', 'Rupees, e.g. 250 or 199.50');
          pricePaise = null;
        }
      }
      const book: ImportBook = {
        row: r.row,
        accessionNo,
        title,
        authors,
        publisher,
        year,
        isbn,
        subject,
        callNumber,
        shelf,
        pricePaise,
        titleId: null,
      };
      return { book, issues };
    });

    // Copies of books already in the catalogue: same ISBN, or same title and author.
    const existing = await repo.titlesMatching(
      ctx.db,
      [...new Set(parsed.flatMap((x) => (x.book.isbn ? [x.book.isbn] : [])))],
      [...new Set(parsed.filter((x) => !x.book.isbn && x.book.title).map((x) => x.book.title))],
    );
    const byIsbn = new Map(existing.filter((t) => t.isbn).map((t) => [t.isbn!, t.id]));
    const byName = new Map(existing.map((t) => [key(t.title, t.authors ?? ''), t.id]));
    const taken = await repo.takenIn(
      ctx.db,
      parsed.flatMap((x) => (x.book.accessionNo ? [x.book.accessionNo] : [])),
    );
    const inFile = new Map<number, number>();
    const outcomes: ImportRowOutcome[] = [];
    const valid: ImportBook[] = [];
    for (const { book, issues } of parsed) {
      book.titleId = book.isbn
        ? (byIsbn.get(book.isbn) ?? null)
        : (byName.get(key(book.title, book.authors ?? '')) ?? null);
      const base = {
        row: book.row,
        admissionNo: book.accessionNo ? String(book.accessionNo) : null,
        name: book.title || null,
        placement: book.titleId ? 'Copy of a book already in the catalogue' : 'New book',
      };
      if (book.accessionNo) {
        const first = inFile.get(book.accessionNo);
        if (first)
          issues.push({
            row: book.row,
            column: 'Accession No',
            code: 'duplicate_in_file',
            message: `Same accession no. as row ${first}`,
          });
        else inFile.set(book.accessionNo, book.row);
        if (!issues.length && taken.has(book.accessionNo)) {
          if (onDuplicate === 'skip') {
            outcomes.push({
              ...base,
              status: 'skip',
              issues: [
                {
                  row: book.row,
                  column: 'Accession No',
                  code: 'exists',
                  message: 'Accession no. already in the catalogue, skipped',
                },
              ],
            });
            continue;
          }
          issues.push({
            row: book.row,
            column: 'Accession No',
            code: 'exists',
            message: 'Accession no. already in the catalogue',
          });
        }
      }
      if (issues.length) {
        outcomes.push({ ...base, status: 'error', issues });
        continue;
      }
      outcomes.push({ ...base, status: 'create', issues: [] });
      valid.push(book);
    }
    return { outcomes, valid };
  }

  const view = (
    l: Awaited<ReturnType<typeof repo.childLoans>>['out'][number],
    rules: LibrarySettings,
    today: string,
  ): ChildBook => {
    const back = l.returnedOn ? ymd(l.returnedOn) : null;
    const daysLate = Math.max(0, between(ymd(l.dueOn), back ?? today));
    return {
      id: l.id,
      title: l.copy.title.title,
      accessionNo: l.copy.accessionNo,
      issuedOn: ymd(l.issuedOn),
      dueOn: ymd(l.dueOn),
      returnedOn: back,
      outcome: l.outcome as ChildBook['outcome'],
      daysLate,
      finePaise: back
        ? l.fineWaivedReason
          ? 0
          : l.finePaise
        : fineFor(rules, daysLate, l.copy.pricePaise),
    };
  };

  return {
    /** A parent's child: books out now and recently back (own-children). */
    async child(who: Principal, studentId: string): Promise<ChildBooks> {
      if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      const since = day(today);
      since.setUTCDate(since.getUTCDate() - 60);
      const [rows, rules] = await Promise.all([
        repo.childLoans(ctx.db, studentId, since),
        loans.rules(),
      ]);
      return {
        out: rows.out.map((l) => view(l, rules, today)),
        recent: rows.recent.map((l) => view(l, rules, today)),
        finePerDayPaise: rules.finePerDayPaise,
      };
    },

    /**
     * Overdue reminders: the parents of a student borrower, or the staff member, in the app on
     * the first day late and then every 7 days while the book is out. Once per loan and day.
     */
    async daily(log?: { info: (o: object, m: string) => void }) {
      const today = todayIst();
      const rows = await repo.overdueOpen(ctx.db, day(today));
      const due = rows.filter((l) => between(ymd(l.dueOn), today) % 7 === 1);
      const students = [...new Set(due.flatMap((l) => (l.studentId ? [l.studentId] : [])))];
      const staff = [...new Set(due.flatMap((l) => (l.staffId ? [l.staffId] : [])))];
      const [parents, staffUsers, rules] = await Promise.all([
        parentLogins(ctx.db, students),
        staffUserIds(ctx.db, staff),
        loans.rules(),
      ]);
      const parentsOf = new Map(parents.map((p) => [p.studentId, p]));
      let sent = 0;
      for (const l of due) {
        const late = between(ymd(l.dueOn), today);
        const p = l.studentId ? parentsOf.get(l.studentId) : null;
        const userIds = p
          ? p.userIds
          : l.staffId
            ? [staffUsers.get(l.staffId)].filter(Boolean)
            : [];
        if (!userIds.length) continue;
        const fine = l.studentId ? fineFor(rules, late, l.copy.pricePaise) : 0;
        sent += await notify(ctx.db, {
          userIds: userIds as string[],
          type: 'library-books.overdue',
          title: p
            ? words('Library book overdue: {book} ({name})', {
                book: l.copy.title.title,
                name: p.firstName,
              })
            : words('Library book overdue: {book}', { book: l.copy.title.title }),
          body: `Due ${ymd(l.dueOn)}, ${late} ${late === 1 ? 'day' : 'days'} late. Please return it to the library${fine ? `; the late fine is ${formatPaise(fine)} so far` : ''}.`,
          link: p ? familyLink('library-books.child', l.studentId) : '/notifications',
          dedupeKey: `library-books.overdue:${l.id}:${today}`,
        });
      }
      log?.info({ overdue: rows.length, reminded: due.length, sent }, 'library overdue reminders');
      return { overdue: rows.length, reminded: due.length, sent };
    },

    /** Data tools dry run of a book register. */
    async planImport(rows: StoredRows, onDuplicate: 'skip' | 'reject') {
      return { outcomes: (await plan(rows, onDuplicate)).outcomes };
    },

    /** Writes the book register: new titles, then copies with their (or the next free) numbers. */
    async commitImport(
      rows: StoredRows,
      onDuplicate: 'skip' | 'reject',
      meta: AuditRequestMeta,
      ref: { jobId: string },
    ) {
      return ctx.db.$transaction(async (tx) => {
        await repo.lockNumbering(tx);
        const { outcomes, valid } = await plan(rows, onDuplicate);
        const titles = new Map<string, string>();
        let next = Math.max(
          await repo.nextAccessionNo(tx),
          ...valid.map((b) => (b.accessionNo ?? 0) + 1),
        );
        let made = 0;
        const copies: Parameters<typeof repo.createCopies>[1] = [];
        for (const b of valid) {
          const k = b.isbn ?? key(b.title, b.authors ?? '');
          let titleId = b.titleId ?? titles.get(k) ?? null;
          if (!titleId) {
            const t = await repo.createTitle(tx, {
              title: b.title,
              authors: b.authors,
              publisher: b.publisher,
              year: b.year,
              isbn: b.isbn,
              subject: b.subject,
              callNumber: b.callNumber,
              createdBy: meta.actorId,
              updatedBy: meta.actorId,
            });
            titleId = t.id;
            made++;
          }
          titles.set(k, titleId);
          copies.push({
            titleId,
            accessionNo: b.accessionNo ?? next++,
            shelf: b.shelf,
            pricePaise: b.pricePaise,
            source: 'other',
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
        }
        if (next > ACCESSION_MAX + 1)
          throw errors.conflict(`Accession numbers go up to ${ACCESSION_MAX}.`);
        await repo.createCopies(tx, copies);
        await ctx.audit.record(tx, meta, {
          action: 'library-books.import',
          entity: 'data_import_job',
          entityId: ref.jobId,
          after: { titles: made, copies: copies.length },
        });
        return {
          created: copies.length,
          skipped: outcomes.filter((o) => o.status === 'skip').length,
          outcomes,
        };
      });
    },
  };
}
