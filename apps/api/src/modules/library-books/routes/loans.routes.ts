import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ACCESSION_MAX,
  LIBRARY_BOOKS_PERMISSIONS as P,
  LibraryBorrowerRefSchema,
  LibraryBorrowerSchema,
  LibraryBorrowerSearchQuerySchema,
  LibraryBorrowerSearchSchema,
  LibraryCopyLookupSchema,
  LibraryIsbnLookupSchema,
  LibraryIssueSchema,
  LibraryLoanSchema,
  LibraryLoansQuerySchema,
  LibraryLoansSchema,
  LibraryLostSchema,
  LibraryReturnSchema,
  LibrarySettingsSchema,
  LibrarySettingsViewSchema,
  ChildBooksSchema,
  LIBRARY_BOOK_COLUMNS,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { extrasService, OVERDUE_JOB } from '../services/extras.service.js';
import { loansService } from '../services/loans.service.js';

/** Loan rules and the issue desk (library-books.md slice 2). */
export async function loansRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = loansService(ctx);
  const tags = ['library-books'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  const extras = extrasService(ctx);

  // Old stock from an Excel register through Data tools, one row per copy (slice 5).
  ctx.imports.provide({
    entity: 'library_books',
    moduleKey: 'library-books',
    permission: P.catalogManage,
    templateVersion: 'library-books-v1',
    columns: LIBRARY_BOOK_COLUMNS,
    plan: (rows, onDuplicate) => extras.planImport(rows, onDuplicate),
    commit: (rows, onDuplicate, meta, ref) => extras.commitImport(rows, onDuplicate, meta, ref),
  });
  // Overdue reminders in the app, 09:00 IST: first day late, then weekly (slice 5).
  ctx.scheduler.daily(OVERDUE_JOB, 'library-books', (log) => extras.daily(log).then(() => {}));

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s child: library books out and recently back',
        params: z.object({ studentId: z.uuid() }),
        response: { 200: ChildBooksSchema },
      },
    },
    (req) => extras.child(req.principal!, req.params.studentId),
  );

  r.get(
    '/settings',
    {
      ...guard(P.catalogRead),
      schema: { tags, summary: 'Loan rules', response: { 200: LibrarySettingsViewSchema } },
    },
    (req) => svc.getSettings(req.principal!),
  );

  r.put(
    '/settings',
    {
      ...guard(P.settingsManage),
      schema: {
        tags,
        summary: 'Change the loan rules (books at once, loan days, renewals)',
        body: LibrarySettingsSchema,
        response: { 200: LibrarySettingsViewSchema },
      },
    },
    (req) => svc.saveSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.get(
    '/borrowers',
    {
      ...guard(P.loanRead),
      schema: {
        tags,
        summary: 'Find students and staff by name, admission no. or employee code',
        querystring: LibraryBorrowerSearchQuerySchema,
        response: { 200: LibraryBorrowerSearchSchema },
      },
    },
    (req) => svc.findBorrowers(req.query.q),
  );

  r.get(
    '/borrowers/:kind/:id',
    {
      ...guard(P.loanRead),
      schema: {
        tags,
        summary: 'A borrower’s books out, limit and what blocks a new loan',
        params: LibraryBorrowerRefSchema,
        response: { 200: LibraryBorrowerSchema },
      },
    },
    (req) => svc.borrower(req.params),
  );

  r.get(
    '/copies/by-accession/:accessionNo',
    {
      ...guard(P.loanRead),
      schema: {
        tags,
        summary: 'A copy by its accession number, with who has it',
        params: z.object({ accessionNo: z.coerce.number().int().min(1).max(ACCESSION_MAX) }),
        response: { 200: LibraryCopyLookupSchema },
      },
    },
    (req) => svc.lookup(req.params.accessionNo),
  );

  r.get(
    '/copies/by-isbn/:isbn',
    {
      ...guard(P.loanRead),
      schema: {
        tags,
        summary: 'Every copy in stock of a book, by its own barcode (ISBN), with who has each',
        params: z.object({ isbn: z.string().max(20) }),
        response: { 200: LibraryIsbnLookupSchema },
      },
    },
    (req) => svc.lookupIsbn(req.params.isbn),
  );

  r.get(
    '/loans',
    {
      ...guard(P.loanRead),
      schema: {
        tags,
        summary: 'Books out (due first), overdue, or returned (latest first)',
        querystring: LibraryLoansQuerySchema,
        response: { 200: LibraryLoansSchema },
      },
    },
    (req) => svc.list(req.query),
  );

  r.post(
    '/loans',
    {
      ...guard(P.loanManage),
      schema: {
        tags,
        summary: 'Issue a copy (by accession number) to a student or staff member',
        body: LibraryIssueSchema,
        response: { 201: LibraryLoanSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.issue(req.body, auditMeta(req))),
  );

  r.post(
    '/loans/:id/return',
    {
      ...guard(P.loanManage),
      schema: {
        tags,
        summary:
          'Take a book back today; a student’s late fine goes on the fee ledger unless waived',
        params: id,
        body: LibraryReturnSchema.nullish(),
        response: { 200: LibraryLoanSchema },
      },
    },
    (req) => svc.return(req.principal!, req.params.id, req.body ?? {}, auditMeta(req)),
  );

  r.post(
    '/loans/:id/lost',
    {
      ...guard(P.loanManage),
      schema: {
        tags,
        summary: 'Mark a lent copy lost or returned damaged; a student is charged its price',
        params: id,
        body: LibraryLostSchema,
        response: { 200: LibraryLoanSchema },
      },
    },
    (req) => svc.lost(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/loans/:id/renew',
    {
      ...guard(P.loanManage),
      schema: {
        tags,
        summary: 'Renew a book that isn’t overdue, from today',
        params: id,
        response: { 200: LibraryLoanSchema },
      },
    },
    (req) => svc.renew(req.params.id, auditMeta(req)),
  );
}
