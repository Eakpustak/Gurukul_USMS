import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EXAMS_PERMISSIONS,
  ExamClassParamsSchema,
  ExamClassSheetSchema,
  ExamDetailSchema,
  ExamIdParamsSchema,
  ExamInputSchema,
  ExamListQuerySchema,
  ExamListSchema,
  ExamPapersPutSchema,
  ExamPatchSchema,
  ExamSchema,
  ExamSettingsPutSchema,
  ExamSettingsSchema,
  GradeScaleIdParamsSchema,
  GradeScaleInputSchema,
  GradeScaleSchema,
  GradingRulesSchema,
  GradingSchema,
  MarkSheetListSchema,
  MarkSheetParamsSchema,
  MarkSheetPutSchema,
  MarkSheetSchema,
  ChildHallTicketParamsSchema,
  ChildHallTicketsSchema,
  ChildReportCardParamsSchema,
  HallTicketParamsSchema,
  HallTicketQuerySchema,
  HallTicketSettingsPutSchema,
  HallTicketSettingsSchema,
  CoschAreaIdParamsSchema,
  CoschAreaInputSchema,
  CoschAreaListSchema,
  CoschAreaSchema,
  CoschSheetPutSchema,
  CoschSheetSchema,
  ChildResultsParamsSchema,
  ReportCardImageParamsSchema,
  ReportCardImageSchema,
  ReportCardQuerySchema,
  ReportCardSettingsPutSchema,
  ReportCardSettingsSchema,
  ResultRemarksPutSchema,
  ResultRemarksSchema,
  ResultSectionParamsSchema,
  ChildResultsSchema,
  ResultClassParamsSchema,
  ResultIdParamsSchema,
  ResultPublishSchema,
  ResultInputSchema,
  ResultListSchema,
  ResultPutSchema,
  ResultSchema,
  ResultSheetQuerySchema,
  ResultSheetSchema,
  SheetActionSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { coschService } from '../services/cosch.service.js';
import { examsService } from '../services/exams.service.js';
import { hallTicketsService } from '../services/halltickets.service.js';
import { gradingService } from '../services/grading.service.js';
import { marksService } from '../services/marks.service.js';
import { reportCardsService } from '../services/reportcards.service.js';
import { resultsService } from '../services/results.service.js';
import { examsPersonalData } from '../repo/personal-data.js';

const P = EXAMS_PERMISSIONS;
const tags = ['exams'];

export async function examsRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(examsPersonalData);
  const svc = examsService(ctx);
  const marks = marksService(ctx);
  const grading = gradingService(ctx);
  const results = resultsService(ctx);
  const cards = reportCardsService(ctx);
  const cosch = coschService(ctx);
  const tickets = hallTicketsService(ctx);
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examRead)],
  };
  const manage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.examManage)],
  };

  const enter = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.marksEnter)],
  };

  r.get(
    '/settings',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's exam rules (half marks allowed?)",
        response: { 200: ExamSettingsSchema },
      },
    },
    (req) => marks.settings(req.principal!),
  );

  r.put(
    '/settings',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change the exam rules (half marks off: 409 while any mark has a half)',
        body: ExamSettingsPutSchema,
        response: { 200: ExamSettingsSchema },
      },
    },
    (req) => marks.putSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.get(
    '/grading',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's grade scales, pass rule and the class names to assign",
        response: { 200: GradingSchema },
      },
    },
    (req) => grading.get(req.principal!),
  );

  r.put(
    '/grading/rules',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Set the pass rule: overall % and how many failed papers are compartment',
        body: GradingRulesSchema,
        response: { 200: GradingRulesSchema },
      },
    },
    (req) => grading.putRules(req.body, auditMeta(req)),
  );

  r.post(
    '/grade-scales',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add a grade scale (the first one becomes the default)',
        body: GradeScaleInputSchema,
        response: { 201: GradeScaleSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return grading.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/grade-scales/:scaleId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change a grade scale: name, bands, classes, default',
        params: GradeScaleIdParamsSchema,
        body: GradeScaleInputSchema,
        response: { 200: GradeScaleSchema },
      },
    },
    (req) => grading.update(req.params.scaleId, req.body, auditMeta(req)),
  );

  r.delete(
    '/grade-scales/:scaleId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a grade scale (not the default while others exist)',
        params: GradeScaleIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => grading.remove(req.params.scaleId, auditMeta(req)),
  );

  r.get(
    '/results',
    {
      ...read,
      schema: {
        tags,
        summary: "A year's results (weighted exams) and its exams to build them from",
        querystring: ExamListQuerySchema,
        response: { 200: ResultListSchema },
      },
    },
    (req) => results.list(req.principal!, req.query.yearId),
  );

  r.post(
    '/results',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Define a result: exams of the year with weights adding up to 100 %',
        body: ResultInputSchema,
        response: { 201: ResultSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return results.create(req.body, auditMeta(req));
    },
  );

  r.put(
    '/results/:resultId',
    {
      ...manage,
      schema: {
        tags,
        summary: "Change a result's name, exams and weights",
        params: ResultIdParamsSchema,
        body: ResultPutSchema,
        response: { 200: ResultSchema },
      },
    },
    (req) => results.update(req.params.resultId, req.body, auditMeta(req)),
  );

  r.delete(
    '/results/:resultId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove a result (marks stay)',
        params: ResultIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => results.remove(req.params.resultId, auditMeta(req)),
  );

  r.get(
    '/results/:resultId/sheet',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.resultsRead)],
      schema: {
        tags,
        summary:
          "One section's result worked out from the marks: subject %, grades, pass / compartment / fail",
        params: ResultIdParamsSchema,
        querystring: ResultSheetQuerySchema,
        response: { 200: ResultSheetSchema },
      },
    },
    (req) => results.sheet(req.principal!, req.params.resultId, req.query.sectionId),
  );

  r.post(
    '/results/:resultId/classes/:classId/publish',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.resultsPublish)],
      schema: {
        tags,
        summary:
          'Publish a result for a class (every mark sheet locked) or unpublish it with a reason',
        params: ResultClassParamsSchema,
        body: ResultPublishSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => results.publish(req.params.resultId, req.params.classId, req.body, auditMeta(req)),
  );

  r.get(
    '/children/:studentId/results',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags,
        summary: "A parent's view of a child's published results (flag exams.parent_results)",
        params: ChildResultsParamsSchema,
        response: { 200: ChildResultsSchema },
      },
    },
    (req) => results.child(req.principal!, req.params.studentId),
  );

  r.get(
    '/:id/mark-sheets',
    {
      ...enter,
      schema: {
        tags,
        summary: "An exam's mark sheets (paper × section) the caller may enter",
        params: ExamIdParamsSchema,
        response: { 200: MarkSheetListSchema },
      },
    },
    (req) => marks.list(req.principal!, req.params.id),
  );

  r.get(
    '/papers/:paperId/sections/:sectionId/marks',
    {
      ...enter,
      schema: {
        tags,
        summary: "One section's marks for a paper",
        params: MarkSheetParamsSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) => marks.get(req.principal!, req.params.paperId, req.params.sectionId),
  );

  r.put(
    '/papers/:paperId/sections/:sectionId/marks',
    {
      ...enter,
      schema: {
        tags,
        summary: 'Save changed marks of a section (marks or AB / ML / EX; both null clears)',
        params: MarkSheetParamsSchema,
        body: MarkSheetPutSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) =>
      marks.put(req.principal!, req.params.paperId, req.params.sectionId, req.body, auditMeta(req)),
  );

  r.post(
    '/papers/:paperId/sections/:sectionId/status',
    {
      ...enter,
      schema: {
        tags,
        summary:
          'Move a mark sheet along: submit → check (class teacher) → lock (principal); return / unlock need a reason',
        params: MarkSheetParamsSchema,
        body: SheetActionSchema,
        response: { 200: MarkSheetSchema },
      },
    },
    (req) =>
      marks.act(req.principal!, req.params.paperId, req.params.sectionId, req.body, auditMeta(req)),
  );

  r.get(
    '',
    {
      ...read,
      schema: {
        tags,
        summary: "A year's exams by first day (default: current year)",
        querystring: ExamListQuerySchema,
        response: { 200: ExamListSchema },
      },
    },
    (req) => svc.list(req.principal!, req.query.yearId),
  );

  r.post(
    '',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add an exam to an academic year',
        body: ExamInputSchema,
        response: { 201: ExamSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.create(req.body, auditMeta(req));
    },
  );

  r.get(
    '/:id',
    {
      ...read,
      schema: {
        tags,
        summary: 'An exam with every class of its year: the subjects it takes and its date sheet',
        params: ExamIdParamsSchema,
        response: { 200: ExamDetailSchema },
      },
    },
    (req) => svc.get(req.principal!, req.params.id),
  );

  r.patch(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Rename an exam, change its kind or days (409 if papers would fall outside)',
        params: ExamIdParamsSchema,
        body: ExamPatchSchema,
        response: { 200: ExamSchema },
      },
    },
    (req) => svc.update(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/:id',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove an exam and its date sheets',
        params: ExamIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.remove(req.params.id, auditMeta(req)),
  );

  r.put(
    '/:id/classes/:classId/papers',
    {
      ...manage,
      schema: {
        tags,
        summary: "Replace one class's date sheet for an exam (empty list = none)",
        params: ExamClassParamsSchema,
        body: ExamPapersPutSchema,
        response: { 200: ExamClassSheetSchema },
      },
    },
    (req) =>
      svc.putPapers(req.principal!, req.params.id, req.params.classId, req.body, auditMeta(req)),
  );

  r.post(
    '/:id/publish',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Publish the date sheet: class teachers and parents are told, Events shows it',
        params: ExamIdParamsSchema,
        response: { 200: ExamSchema },
      },
    },
    (req) => svc.publish(req.params.id, auditMeta(req)),
  );

  /* ---------- Report cards (slice 7) ---------- */

  const signedIn = { onRequest: [ctx.guards.authenticate] };
  const cardManage = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.reportCardManage)],
  };
  const pdf = (reply: FastifyReply, f: { pdf: Buffer; fileName: string }) =>
    reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `inline; filename="${f.fileName.replace(/[^\w.-]/g, '_')}"`)
      .header('cache-control', 'no-store')
      .send(f.pdf);

  r.get(
    '/report-cards/settings',
    {
      ...read,
      schema: {
        tags,
        summary: "What the school's report card shows",
        response: { 200: ReportCardSettingsSchema },
      },
    },
    (req) => cards.settings(req.principal!),
  );

  r.put(
    '/report-cards/settings',
    {
      ...cardManage,
      schema: {
        tags,
        summary: 'Choose what the report card shows (signature image needs an upload: 409)',
        body: ReportCardSettingsPutSchema,
        response: { 200: ReportCardSettingsSchema },
      },
    },
    (req) => cards.putSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.put(
    '/report-cards/images/:image',
    {
      ...cardManage,
      bodyLimit: Math.ceil(2 * 1024 * 1024 * 1.4) + 16 * 1024,
      schema: {
        tags,
        summary:
          'Set the principal signature, or the school logo all documents share (PNG / JPG ≤ 2 MB)',
        params: ReportCardImageParamsSchema,
        body: ReportCardImageSchema,
        response: { 200: ReportCardSettingsSchema },
      },
    },
    (req) => cards.setImage(req.principal!, req.params.image, req.body, auditMeta(req)),
  );

  r.delete(
    '/report-cards/images/:image',
    {
      ...cardManage,
      schema: {
        tags,
        summary: 'Remove the logo or signature (signature in use: 409)',
        params: ReportCardImageParamsSchema,
        response: { 200: ReportCardSettingsSchema },
      },
    },
    (req) => cards.removeImage(req.principal!, req.params.image, auditMeta(req)),
  );

  r.get(
    '/results/:resultId/sections/:sectionId/remarks',
    {
      ...signedIn,
      schema: {
        tags,
        summary:
          "Class teacher remarks of a section (exams:remarks:write or exams:reportcard:print, own-class = class teacher's sections)",
        params: ResultSectionParamsSchema,
        response: { 200: ResultRemarksSchema },
      },
    },
    (req) => cards.remarks(req.principal!, req.params.resultId, req.params.sectionId),
  );

  r.put(
    '/results/:resultId/sections/:sectionId/remarks',
    {
      ...signedIn,
      schema: {
        tags,
        summary: 'Write remarks (blank = none); refused while the class is published (409)',
        params: ResultSectionParamsSchema,
        body: ResultRemarksPutSchema,
        response: { 200: ResultRemarksSchema },
      },
    },
    (req) =>
      cards.putRemarks(
        req.principal!,
        req.params.resultId,
        req.params.sectionId,
        req.body,
        auditMeta(req),
      ),
  );

  r.get(
    '/results/:resultId/sections/:sectionId/report-cards.pdf',
    {
      ...signedIn,
      schema: {
        tags,
        summary:
          "Report cards as a PDF: one student (?studentId) or the whole section; class published (else 409). exams:reportcard:print, own-class = class teacher's sections",
        params: ResultSectionParamsSchema,
        querystring: ReportCardQuerySchema,
      },
    },
    async (req, reply) =>
      pdf(
        reply,
        await cards.staffPdf(
          req.principal!,
          req.params.resultId,
          req.params.sectionId,
          req.query.studentId,
        ),
      ),
  );

  r.get(
    '/children/:studentId/results/:resultId/report-card.pdf',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags,
        summary:
          "Parent: the child's report card for a published result (flag exams.parent_results)",
        params: ChildReportCardParamsSchema,
      },
    },
    async (req, reply) =>
      pdf(reply, await cards.childPdf(req.principal!, req.params.studentId, req.params.resultId)),
  );

  /* ---------- Co-scholastic (slice 8) ---------- */

  r.get(
    '/co-scholastic',
    {
      ...read,
      schema: {
        tags,
        summary: "The school's co-scholastic areas, each with its own grades and classes",
        response: { 200: CoschAreaListSchema },
      },
    },
    (req) => cosch.list(req.principal!),
  );

  r.post(
    '/co-scholastic',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add an area (name unique, 2–10 grades best first, classes by name)',
        body: CoschAreaInputSchema,
        response: { 201: CoschAreaSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return cosch.create(req.body, auditMeta(req));
    },
  );

  r.post(
    '/co-scholastic/starters',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Add the starter areas the school does not have yet (A / B / C)',
        response: { 200: z.object({ data: z.array(CoschAreaSchema) }) },
      },
    },
    async (req) => ({ data: await cosch.starters(auditMeta(req)) }),
  );

  r.put(
    '/co-scholastic/:areaId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Change an area (a grade students have can’t be dropped: 409)',
        params: CoschAreaIdParamsSchema,
        body: CoschAreaInputSchema,
        response: { 200: CoschAreaSchema },
      },
    },
    (req) => cosch.update(req.params.areaId, req.body, auditMeta(req)),
  );

  r.delete(
    '/co-scholastic/:areaId',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Remove an area nobody is graded in (else 409)',
        params: CoschAreaIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => cosch.remove(req.params.areaId, auditMeta(req)),
  );

  r.get(
    '/results/:resultId/sections/:sectionId/co-scholastic',
    {
      ...signedIn,
      schema: {
        tags,
        summary:
          "A section's co-scholastic grades for a result (exams:remarks:write or exams:reportcard:print, own-class)",
        params: ResultSectionParamsSchema,
        response: { 200: CoschSheetSchema },
      },
    },
    (req) => cosch.sheet(req.principal!, req.params.resultId, req.params.sectionId),
  );

  r.put(
    '/results/:resultId/sections/:sectionId/co-scholastic',
    {
      ...signedIn,
      schema: {
        tags,
        summary: 'Grade students (null = not graded); refused while the class is published (409)',
        params: ResultSectionParamsSchema,
        body: CoschSheetPutSchema,
        response: { 200: CoschSheetSchema },
      },
    },
    (req) =>
      cosch.put(
        req.principal!,
        req.params.resultId,
        req.params.sectionId,
        req.body,
        auditMeta(req),
      ),
  );

  /* ---------- Hall tickets (slice 9) ---------- */

  r.get(
    '/hall-tickets/settings',
    {
      ...read,
      schema: {
        tags,
        summary: 'What every hall ticket prints: the school’s instructions',
        response: { 200: HallTicketSettingsSchema },
      },
    },
    (req) => tickets.settings(req.principal!),
  );

  r.put(
    '/hall-tickets/settings',
    {
      ...manage,
      schema: {
        tags,
        summary: 'Set the hall ticket instructions (≤ 1500 characters; empty = none)',
        body: HallTicketSettingsPutSchema,
        response: { 200: HallTicketSettingsSchema },
      },
    },
    (req) => tickets.putSettings(req.principal!, req.body, auditMeta(req)),
  );

  r.get(
    '/:id/sections/:sectionId/hall-tickets.pdf',
    {
      ...signedIn,
      schema: {
        tags,
        summary:
          "Hall tickets as a PDF, two to a page: one student (?studentId) or the section; the class needs papers in the exam (else 409). exams:hallticket:print, own-class = class teacher's sections",
        params: HallTicketParamsSchema,
        querystring: HallTicketQuerySchema,
      },
    },
    async (req, reply) =>
      pdf(
        reply,
        await tickets.staffPdf(
          req.principal!,
          req.params.id,
          req.params.sectionId,
          req.query.studentId,
        ),
      ),
  );

  r.get(
    '/children/:studentId/hall-tickets',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags,
        summary:
          "Parent: the child's exams with a hall ticket, not over yet (flag exams.parent_hall_tickets)",
        params: z.object({ studentId: z.uuid() }),
        response: { 200: ChildHallTicketsSchema },
      },
    },
    (req) => tickets.childList(req.principal!, req.params.studentId),
  );

  r.get(
    '/children/:studentId/exams/:examId/hall-ticket.pdf',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission(P.childRead)],
      schema: {
        tags,
        summary: "Parent: the child's hall ticket (flag exams.parent_hall_tickets)",
        params: ChildHallTicketParamsSchema,
      },
    },
    async (req, reply) =>
      pdf(reply, await tickets.childPdf(req.principal!, req.params.studentId, req.params.examId)),
  );
}
