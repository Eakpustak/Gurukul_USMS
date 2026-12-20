import {
  LIBRARY_BOOKS_PERMISSIONS as P,
  LIBRARY_LABELS_MAX,
  type LibraryCopiesInputSchema,
  type LibraryCopyUpdateSchema,
  type LibraryLabelsQuerySchema,
  type LibraryReasonSchema,
  type LibraryTitle,
  type LibraryTitleCreateSchema,
  type LibraryTitleDetail,
  type LibraryTitleInputSchema,
  type LibraryTitles,
  type LibraryBookInfo,
  type PhotoUploadSchema,
  normaliseIsbn,
  todayIst,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { libraryBooksRepo as repo } from '../repo/library-books.repo.js';
import { findBookInfo } from './book-info.js';
import { loansService } from './loans.service.js';
import { copyView } from './views.js';

type TitleRow = NonNullable<Awaited<ReturnType<typeof repo.title>>>;
type TitleIn = z.output<typeof LibraryTitleInputSchema>;
type CopiesIn = z.output<typeof LibraryCopiesInputSchema>;

const day = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

const titleView = (
  ctx: PlatformContext,
  t: TitleRow,
  c?: { copies: number; available: number },
): LibraryTitle => ({
  id: t.id,
  title: t.title,
  authors: t.authors,
  publisher: t.publisher,
  edition: t.edition,
  year: t.year,
  isbn: t.isbn,
  language: t.language,
  subject: t.subject,
  callNumber: t.callNumber,
  notes: t.notes,
  coverUrl: t.coverFileId ? ctx.files.link(t.coverFileId) : null,
  copies: c?.copies ?? 0,
  available: c?.available ?? 0,
});

const titleData = (b: TitleIn) => ({
  title: b.title,
  authors: b.authors ?? null,
  publisher: b.publisher ?? null,
  edition: b.edition ?? null,
  year: b.year ?? null,
  isbn: b.isbn ?? null,
  language: b.language ?? null,
  subject: b.subject ?? null,
  callNumber: b.callNumber ?? null,
  notes: b.notes ?? null,
});

/** A racing add of the same ISBN hits the unique key. */
const isbnTaken = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** The catalogue: books (titles) and their copies with accession numbers (slice 1). */
export function catalogService(ctx: PlatformContext) {
  const canManage = (who: Principal) => who.permissions.has(P.catalogManage);
  const loans = loansService(ctx);

  async function isbnFree(isbn: string | null | undefined, except?: string) {
    if (!isbn) return;
    const other = await repo.byIsbn(ctx.db, isbn);
    if (other && other.id !== except)
      throw new AppError(
        'CONFLICT',
        409,
        `This ISBN is already in the catalogue as “${other.title}”. Add copies to that book instead.`,
        { reason: 'isbn_taken', titleId: other.id },
      );
  }

  /** Adds `count` copies with consecutive accession numbers; returns them. */
  async function addCopies(tx: Tx, titleId: string, b: CopiesIn, by: string | null) {
    await repo.lockNumbering(tx);
    const first = b.firstAccessionNo ?? (await repo.nextAccessionNo(tx));
    const last = first + b.count - 1;
    if (last > 9_999_999) throw errors.conflict('Accession numbers go up to 9999999.');
    const taken = await repo.taken(tx, first, last);
    if (taken.length)
      throw new AppError(
        'CONFLICT',
        409,
        `Accession number${taken.length > 1 ? 's' : ''} ${taken.slice(0, 5).join(', ')}${taken.length > 5 ? '…' : ''} already used.`,
        { reason: 'accession_taken', taken: taken.slice(0, 20) },
      );
    await repo.createCopies(
      tx,
      Array.from({ length: b.count }, (_, i) => ({
        titleId,
        accessionNo: first + i,
        shelf: b.shelf ?? null,
        pricePaise: b.pricePaise ?? null,
        acquiredOn: day(b.acquiredOn),
        source: b.source,
        sourceName: b.sourceName ?? null,
        billNo: b.billNo ?? null,
        createdBy: by,
        updatedBy: by,
      })),
    );
    return { first, last };
  }

  const svc = {
    async list(
      who: Principal,
      q: { q?: string; page: number; pageSize: number },
    ): Promise<LibraryTitles> {
      const [rows, total] = await repo.titles(ctx.db, q.q, (q.page - 1) * q.pageSize, q.pageSize);
      const [counts, totals, nextAccessionNo] = await Promise.all([
        repo.counts(
          ctx.db,
          rows.map((r) => r.id),
        ),
        repo.totals(ctx.db),
        repo.nextAccessionNo(ctx.db),
      ]);
      return {
        data: rows.map((r) => titleView(ctx, r, counts.get(r.id))),
        total,
        page: q.page,
        pageSize: q.pageSize,
        totals,
        nextAccessionNo,
        canManage: canManage(who),
      };
    },

    async get(who: Principal, id: string): Promise<LibraryTitleDetail> {
      const t = await repo.title(ctx.db, id);
      if (!t) throw errors.notFound('Book');
      const copies = await repo.copiesOf(ctx.db, id);
      const live = copies.filter((c) => c.status === 'available' || c.status === 'issued');
      // Who has a copy is for those who may see loans (§13 (10)).
      const out = who.permissions.has(P.loanRead)
        ? await loans.openLoans(copies.filter((c) => c.status === 'issued').map((c) => c.id))
        : new Map();
      return {
        ...titleView(ctx, t, {
          copies: live.length,
          available: live.filter((c) => c.status === 'available').length,
        }),
        copyList: copies.map((c) => copyView(c, out.get(c.id) ?? null)),
        canManage: canManage(who),
      };
    },

    async create(
      who: Principal,
      b: z.output<typeof LibraryTitleCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      await isbnFree(b.isbn);
      const id = await ctx.db
        .$transaction(async (tx) => {
          const t = await repo.createTitle(tx, {
            ...titleData(b),
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          const range = await addCopies(tx, t.id, b.copies, meta.actorId);
          await ctx.audit.record(tx, meta, {
            action: 'library-books.title.create',
            entity: 'lbk_title',
            entityId: t.id,
            after: { title: t.title, isbn: t.isbn, copies: b.copies.count, ...range },
          });
          return t.id;
        })
        .catch((e: unknown) => {
          if (isbnTaken(e)) throw errors.conflict('This ISBN is already in the catalogue.');
          throw e;
        });
      return svc.get(who, id);
    },

    async update(who: Principal, id: string, b: TitleIn, meta: AuditRequestMeta) {
      const t = await repo.title(ctx.db, id);
      if (!t) throw errors.notFound('Book');
      await isbnFree(b.isbn, id);
      const data = titleData(b);
      const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => t[k] !== data[k]);
      if (changed.length)
        await ctx.db
          .$transaction(async (tx) => {
            await repo.updateTitle(tx, id, { ...data, updatedBy: meta.actorId });
            await ctx.audit.record(tx, meta, {
              action: 'library-books.title.update',
              entity: 'lbk_title',
              entityId: id,
              before: Object.fromEntries(changed.map((k) => [k, t[k]])),
              after: Object.fromEntries(changed.map((k) => [k, data[k]])),
            });
          })
          .catch((e: unknown) => {
            if (isbnTaken(e)) throw errors.conflict('This ISBN is already in the catalogue.');
            throw e;
          });
      return svc.get(who, id);
    },

    /** Details and cover for an ISBN from a public catalogue; nothing is saved (§13 (23)). */
    async info(raw: string): Promise<LibraryBookInfo> {
      const isbn = normaliseIsbn(raw);
      if (!isbn) throw new AppError('VALIDATION_ERROR', 400, 'Not a valid ISBN (check the digits)');
      const mine = await repo.byAnyIsbn(ctx.db, isbn);
      return {
        ...(await findBookInfo(isbn)),
        existing: mine ? { id: mine.id, title: mine.title } : null,
      };
    },

    async setCover(
      who: Principal,
      id: string,
      b: z.output<typeof PhotoUploadSchema>,
      meta: AuditRequestMeta,
    ) {
      const t = await repo.title(ctx.db, id);
      if (!t) throw errors.notFound('Book');
      await ctx.db.$transaction(async (tx) => {
        const file = await ctx.files.store(tx, {
          data: Buffer.from(b.file, 'base64'),
          fileName: b.fileName,
          kind: 'image',
          ownerType: 'lbk_title',
          ownerId: id,
          actorId: meta.actorId,
        });
        if (t.coverFileId) await ctx.files.remove(tx, t.coverFileId);
        await repo.updateTitle(tx, id, { coverFileId: file.id, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'library-books.cover.set',
          entity: 'lbk_title',
          entityId: id,
          after: { fileId: file.id, size: file.size },
        });
      });
      return svc.get(who, id);
    },

    async removeCover(who: Principal, id: string, meta: AuditRequestMeta) {
      const t = await repo.title(ctx.db, id);
      if (!t) throw errors.notFound('Book');
      const fileId = t.coverFileId;
      if (fileId)
        await ctx.db.$transaction(async (tx) => {
          await ctx.files.remove(tx, fileId);
          await repo.updateTitle(tx, id, { coverFileId: null, updatedBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'library-books.cover.remove',
            entity: 'lbk_title',
            entityId: id,
          });
        });
      return svc.get(who, id);
    },

    async addMore(who: Principal, titleId: string, b: CopiesIn, meta: AuditRequestMeta) {
      if (!(await repo.title(ctx.db, titleId))) throw errors.notFound('Book');
      await ctx.db.$transaction(async (tx) => {
        const range = await addCopies(tx, titleId, b, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'library-books.copies.add',
          entity: 'lbk_title',
          entityId: titleId,
          after: { copies: b.count, ...range },
        });
      });
      return svc.get(who, titleId);
    },

    /** Copies to print barcode labels for, in the order of their numbers. */
    async labels(q: z.output<typeof LibraryLabelsQuerySchema>) {
      const rows = await repo.labels(
        ctx.db,
        { from: q.from, to: q.to, titleId: q.titleId, noIsbn: q.noIsbn === '1' },
        LIBRARY_LABELS_MAX + 1,
      );
      return {
        data: rows
          .slice(0, LIBRARY_LABELS_MAX)
          .map((c) => ({ accessionNo: c.accessionNo, title: c.title.title })),
        more: rows.length > LIBRARY_LABELS_MAX,
      };
    },

    async updateCopy(
      who: Principal,
      id: string,
      b: z.output<typeof LibraryCopyUpdateSchema>,
      meta: AuditRequestMeta,
    ) {
      const c = await repo.copy(ctx.db, id);
      if (!c) throw errors.notFound('Copy');
      const data = {
        shelf: b.shelf ?? null,
        pricePaise: b.pricePaise ?? null,
        acquiredOn: day(b.acquiredOn),
        source: b.source,
        sourceName: b.sourceName ?? null,
        billNo: b.billNo ?? null,
      };
      await ctx.db.$transaction(async (tx) => {
        await repo.updateCopy(tx, id, { ...data, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'library-books.copy.update',
          entity: 'lbk_copy',
          entityId: id,
          before: { shelf: c.shelf, pricePaise: c.pricePaise, source: c.source },
          after: {
            accessionNo: c.accessionNo,
            shelf: data.shelf,
            pricePaise: data.pricePaise,
            source: data.source,
          },
        });
      });
      return svc.get(who, c.titleId);
    },

    /** Weeded, damaged beyond use, or entered by mistake: kept with the reason (§13 (6)). */
    async withdraw(
      who: Principal,
      id: string,
      b: z.output<typeof LibraryReasonSchema>,
      meta: AuditRequestMeta,
    ) {
      const c = await repo.copy(ctx.db, id);
      if (!c) throw errors.notFound('Copy');
      if (c.status !== 'available')
        throw new AppError(
          'CONFLICT',
          409,
          c.status === 'issued'
            ? 'This copy is issued; take it back first.'
            : 'Only a copy on the shelf can be withdrawn.',
          { reason: c.status },
        );
      await ctx.db.$transaction(async (tx) => {
        const moved = await repo.moveCopy(tx, id, 'available', {
          status: 'withdrawn',
          withdrawnOn: day(todayIst()),
          withdrawnReason: b.reason,
          updatedBy: meta.actorId,
        });
        if (!moved) throw errors.conflict('This copy just changed; reload.');
        await ctx.audit.record(tx, meta, {
          action: 'library-books.copy.withdraw',
          entity: 'lbk_copy',
          entityId: id,
          after: { accessionNo: c.accessionNo, reason: b.reason },
        });
      });
      return svc.get(who, c.titleId);
    },

    /** Undo a withdrawal (e.g. withdrawn by mistake). */
    async reinstate(who: Principal, id: string, meta: AuditRequestMeta) {
      const c = await repo.copy(ctx.db, id);
      if (!c) throw errors.notFound('Copy');
      // Withdrawn by mistake, or a lost copy that turned up (its charge stays on the ledger).
      if (c.status !== 'withdrawn' && c.status !== 'lost')
        throw errors.conflict('This copy isn’t withdrawn or lost.');
      await ctx.db.$transaction(async (tx) => {
        if (
          !(await repo.moveCopy(tx, id, c.status, {
            status: 'available',
            withdrawnOn: null,
            withdrawnReason: null,
            updatedBy: meta.actorId,
          }))
        )
          throw errors.conflict('This copy just changed; reload.');
        await ctx.audit.record(tx, meta, {
          action: 'library-books.copy.reinstate',
          entity: 'lbk_copy',
          entityId: id,
          before: { status: c.status, reason: c.withdrawnReason },
          after: { accessionNo: c.accessionNo },
        });
      });
      return svc.get(who, c.titleId);
    },
  };
  return svc;
}
