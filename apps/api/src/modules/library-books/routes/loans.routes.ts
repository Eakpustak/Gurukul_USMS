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
  LibraryIssueSchema,
  LibraryLoanSchema,
  LibraryLoansQuerySchema,
  LibraryLoansSchema,
  LibrarySettingsSchema,
  LibrarySettingsViewSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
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
        summary: 'Take a book back today',
        params: id,
        response: { 200: LibraryLoanSchema },
      },
    },
    (req) => svc.return(req.params.id, auditMeta(req)),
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
