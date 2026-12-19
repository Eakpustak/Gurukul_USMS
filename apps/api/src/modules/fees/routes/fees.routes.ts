import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  FEES_PERMISSIONS,
  FeeClassParamsSchema,
  FeeClassPutSchema,
  FeeClassSchema,
  FeeHeadInputSchema,
  FeeHeadListSchema,
  FeeHeadPatchSchema,
  FeeHeadSchema,
  FeeIdParamsSchema,
  FeeStructureQuerySchema,
  FeeStructureSchema,
  FeeHeadParamsSchema,
  FeeHeadPlanPutSchema,
  FeeInstallmentInputSchema,
  FeeInstallmentPatchSchema,
  FeeInstallmentQuickSchema,
  FeeInstallmentSchema,
  FeePlanSchema,
  FeeConcessionCancelSchema,
  FeeConcessionDecisionSchema,
  FeeConcessionInputSchema,
  FeeConcessionListSchema,
  FeeConcessionQuerySchema,
  FeeConcessionSchema,
  FeeSettingsSchema,
  FeeSettingsPutSchema,
  FeeDueParamsSchema,
  FineWaiverSchema,
  ChildFeesParamsSchema,
  ChildFeesSchema,
  ChildReceiptParamsSchema,
  CollectionQuerySchema,
  CollectionReportSchema,
  DefaultersQuerySchema,
  DefaultersReportSchema,
  FeeDashboardSchema,
  FeeAdjustmentDecisionSchema,
  CarryQuerySchema,
  CarryInputSchema,
  CreditRefundInputSchema,
  FEE_OPENING_COLUMNS,
  BankExplainSchema,
  BankItemExplainSchema,
  BankMatchSchema,
  BankQuerySchema,
  BankUploadResultSchema,
  BankUploadSchema,
  BankViewSchema,
  OpeningBatchListSchema,
  OpeningBatchPatchSchema,
  OpeningBatchSchema,
  CreditRefundListSchema,
  CreditRefundPaySchema,
  CreditRefundQuerySchema,
  CreditRefundSchema,
  CarryPreviewSchema,
  CarryResultSchema,
  FeeAdjustmentInputSchema,
  FeeAdjustmentListSchema,
  FeeAdjustmentQuerySchema,
  FeeAdjustmentSchema,
  ReminderResultSchema,
  ReminderSendSchema,
  FeeStudentParamsSchema,
  FeeStudentSchema,
  FeeRaisePreviewSchema,
  FeeRaiseResultSchema,
  FeeStudentDuesSchema,
  FeePaymentBounceSchema,
  FeePaymentCancelSchema,
  FeePaymentInputSchema,
  FeePaymentListSchema,
  FeePaymentQuerySchema,
  FeePaymentSchema,
  FeeReceiptSchema,
  CashbookQuerySchema,
  CashbookSchema,
  CashDayApproveSchema,
  CashDayCloseSchema,
  CashDayReopenSchema,
  CashOutInputSchema,
  ChildOnlineSchema,
  OnlineCheckoutSchema,
  OnlineConfirmSchema,
  OnlineKeyCheckSchema,
  OnlineOrderInputSchema,
  OnlineOrderListSchema,
  OnlineOrderParamsSchema,
  OnlineOrderQuerySchema,
  OnlineOrderResultSchema,
  PayLinkCheckoutSchema,
  PayLinkConfirmSchema,
  PayLinkOpenSchema,
  PayLinkParamsSchema,
  PayLinkStatusSchema,
  OnlineSettingsPutSchema,
  OnlineSettingsSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { errors } from '../../../platform/errors/index.js';
import { feesService } from '../services/fees.service.js';
import { planService } from '../services/plan.service.js';
import { concessionService } from '../services/concession.service.js';
import { duesService } from '../services/dues.service.js';
import { paymentsService } from '../services/payments.service.js';
import { cashbookService } from '../services/cashbook.service.js';
import { childService } from '../services/child.service.js';
import { reportsService } from '../services/reports.service.js';
import { REMINDER_JOB, remindersService } from '../services/reminders.service.js';
import { gatewayService } from '../services/gateway.service.js';
import { onlineService } from '../services/online.service.js';
import { adjustmentsService } from '../services/adjustments.service.js';
import { carryService } from '../services/carry.service.js';
import { creditRefundsService } from '../services/refunds-credit.service.js';
import { openingService } from '../services/opening.service.js';
import { bankService } from '../services/bank.service.js';
import { tenant } from '../../../platform/tenant.js';
import { feesPersonalData } from '../repo/personal-data.js';

const P = FEES_PERMISSIONS;
const tags = ['fees'];

export async function feesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(feesPersonalData);
  const svc = feesService(ctx);
  const plan = planService(ctx);
  const conc = concessionService(ctx);
  const dues = duesService(ctx);
  const pay = paymentsService(ctx);
  const cash = cashbookService(ctx);
  const child = childService(ctx);
  const reports = reportsService(ctx);
  const reminders = remindersService(ctx);
  const gateway = gatewayService(ctx);
  const online = onlineService(ctx);
  const adjust = adjustmentsService(ctx);
  const carry = carryService(ctx);
  const creditRefunds = creditRefundsService(ctx);
  const opening = openingService(ctx);
  const bank = bankService(ctx);
  // Opening balances come in through Data tools as a batch the principal approves (slice 16).
  ctx.imports.provide({
    entity: 'fee_opening_balances',
    moduleKey: 'fees',
    permission: P.adjustmentWrite,
    templateVersion: 'fee-opening-v1',
    columns: FEE_OPENING_COLUMNS,
    plan: (rows, onDuplicate) => opening.planImport(rows, onDuplicate),
    commit: (rows, onDuplicate, meta, ref) => opening.commitImport(rows, onDuplicate, meta, ref),
  });
  // Daily reminder run (09:00 IST), once per school and day (platform scheduler).
  ctx.scheduler.daily(REMINDER_JOB, 'fees', (log) => reminders.daily(log));
  /** Allowed with any one of these permissions. */
  const anyOf = (...permissions: string[]) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [
      async (req: FastifyRequest) => {
        if (!req.principal) throw errors.unauthenticated();
        if (!permissions.some((p) => req.principal!.permissions.has(p)))
          throw errors.forbidden(permissions[0]!);
      },
    ],
  });
  const guard = (permission: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(permission)],
  });
  const read = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.structureRead)],
  };
  const write = {
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(P.structureWrite)],
  };

  r.get(
    '/heads',
    {
      ...read,
      schema: {
        tags,
        summary: 'Fee heads, by name, with how many classes charge each',
        response: { 200: FeeHeadListSchema },
      },
    },
    () => svc.listHeads(),
  );

  r.post(
    '/heads',
    {
      ...write,
      schema: {
        tags,
        summary: 'Add a fee head',
        body: FeeHeadInputSchema,
        response: { 201: FeeHeadSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return svc.createHead(req.body, auditMeta(req));
    },
  );

  r.patch(
    '/heads/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Rename, re-time, archive or restore a fee head',
        params: FeeIdParamsSchema,
        body: FeeHeadPatchSchema,
        response: { 200: FeeHeadSchema },
      },
    },
    (req) => svc.updateHead(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/heads/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Delete a fee head no class charges (409 otherwise: archive it)',
        params: FeeIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => svc.removeHead(req.params.id, auditMeta(req)),
  );

  r.get(
    '/structures',
    {
      ...read,
      schema: {
        tags,
        summary:
          "A year's fee structure: every class with its amount per head (default: current year)",
        querystring: FeeStructureQuerySchema,
        response: { 200: FeeStructureSchema },
      },
    },
    (req) => svc.structure(req.principal!, req.query.yearId),
  );

  r.put(
    '/structures/:classId',
    {
      ...write,
      schema: {
        tags,
        summary: "Replace one class's fee structure (empty list = none)",
        params: FeeClassParamsSchema,
        body: FeeClassPutSchema,
        response: { 200: FeeClassSchema },
      },
    },
    (req) => svc.putClass(req.params.classId, req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ installment plans */

  r.get(
    '/plan',
    {
      ...read,
      schema: {
        tags,
        summary:
          "A year's installment plan: installments, each head's charges per installment and what every class owes per installment",
        querystring: FeeStructureQuerySchema,
        response: { 200: FeePlanSchema },
      },
    },
    (req) => plan.plan(req.principal!, req.query.yearId),
  );

  r.post(
    '/installments',
    {
      ...write,
      schema: {
        tags,
        summary: 'Add an installment (name + due date) to a year',
        body: FeeInstallmentInputSchema,
        response: { 201: FeeInstallmentSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return plan.createInstallment(req.body, auditMeta(req));
    },
  );

  r.post(
    '/installments/quick-setup',
    {
      ...write,
      schema: {
        tags,
        summary:
          "Make a year's installments in one go: monthly, quarterly, half-yearly or one for the year (409 if it has any)",
        body: FeeInstallmentQuickSchema,
        response: { 201: FeePlanSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return plan.quickSetup(req.principal!, req.body, auditMeta(req));
    },
  );

  r.patch(
    '/installments/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Rename an installment or move its due date',
        params: FeeIdParamsSchema,
        body: FeeInstallmentPatchSchema,
        response: { 200: FeeInstallmentSchema },
      },
    },
    (req) => plan.updateInstallment(req.params.id, req.body, auditMeta(req)),
  );

  r.delete(
    '/installments/:id',
    {
      ...write,
      schema: {
        tags,
        summary: 'Delete an installment and the charges planned in it',
        params: FeeIdParamsSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (req) => plan.removeInstallment(req.params.id, auditMeta(req)),
  );

  r.put(
    '/plan/:headId',
    {
      ...write,
      schema: {
        tags,
        summary:
          "Replace one head's charges per installment for a year (must add up to its charges per year; empty = off the plan)",
        params: FeeHeadParamsSchema,
        body: FeeHeadPlanPutSchema,
        response: { 200: FeePlanSchema },
      },
    },
    (req) => plan.putHeadPlan(req.principal!, req.params.headId, req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ concessions */

  r.get(
    '/concessions',
    {
      ...guard(P.concessionRead),
      schema: {
        tags,
        summary:
          "A year's concessions by status (default: current year, pending), with the school's rules",
        querystring: FeeConcessionQuerySchema,
        response: { 200: FeeConcessionListSchema },
      },
    },
    (req) => conc.list(req.principal!, req.query),
  );

  r.post(
    '/concessions',
    {
      ...guard(P.concessionWrite),
      schema: {
        tags,
        summary:
          'Add a concession for a student and year (waits for approval when the school requires it)',
        body: FeeConcessionInputSchema,
        response: { 201: FeeConcessionSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return conc.create(req.body, auditMeta(req));
    },
  );

  r.post(
    '/concessions/:id/decide',
    {
      ...guard(P.concessionApprove),
      schema: {
        tags,
        summary: 'Approve or decline a pending concession (not your own)',
        params: FeeIdParamsSchema,
        body: FeeConcessionDecisionSchema,
        response: { 200: FeeConcessionSchema },
      },
    },
    (req) => conc.decide(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/concessions/:id/cancel',
    {
      ...guard(P.concessionWrite),
      schema: {
        tags,
        summary: 'Cancel a pending or approved concession (kept on record)',
        params: FeeIdParamsSchema,
        body: FeeConcessionCancelSchema,
        response: { 200: FeeConcessionSchema },
      },
    },
    (req) => conc.cancel(req.params.id, req.body, auditMeta(req)),
  );

  r.get(
    '/students/:studentId',
    {
      ...guard(P.concessionRead),
      schema: {
        tags,
        summary: "A student's fees for a year after approved concessions (default: current year)",
        params: FeeStudentParamsSchema,
        querystring: FeeStructureQuerySchema,
        response: { 200: FeeStudentSchema },
      },
    },
    (req) => conc.studentFees(req.params.studentId, req.query.yearId),
  );

  r.get(
    '/settings',
    {
      ...guard(P.concessionRead),
      schema: { tags, summary: "The school's fee rules", response: { 200: FeeSettingsSchema } },
    },
    () => conc.settings(),
  );

  r.put(
    '/settings',
    {
      ...guard(P.concessionApprove),
      schema: {
        tags,
        summary: "Set the school's concession rules (approval needed; stack or biggest only)",
        body: FeeSettingsPutSchema,
        response: { 200: FeeSettingsSchema },
      },
    },
    (req) => conc.putSettings(req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ dues and ledger */

  r.get(
    '/installments/:id/raise',
    {
      ...guard(P.duesRaise),
      schema: {
        tags,
        summary:
          "Preview raising an installment's dues: who is charged what, who is skipped and why",
        params: FeeIdParamsSchema,
        response: { 200: FeeRaisePreviewSchema },
      },
    },
    (req) => dues.preview(req.params.id),
  );

  r.post(
    '/installments/:id/raise',
    {
      ...guard(P.duesRaise),
      schema: {
        tags,
        summary:
          "Raise an installment's dues for every student who owes it and isn't raised yet (409 while a charged head isn't fully placed)",
        params: FeeIdParamsSchema,
        response: { 200: FeeRaiseResultSchema },
      },
    },
    (req) => dues.raise(req.params.id, auditMeta(req)),
  );

  r.get(
    '/students/:studentId/dues',
    {
      ...guard(P.duesRead),
      schema: {
        tags,
        summary: "A student's raised dues and fee ledger for a year (default: current year)",
        params: FeeStudentParamsSchema,
        querystring: FeeStructureQuerySchema,
        response: { 200: FeeStudentDuesSchema },
      },
    },
    (req) => dues.studentDues(req.principal!, req.params.studentId, req.query.yearId),
  );

  /* ------------------------------------------------------------ collection and receipts */

  r.get(
    '/payments',
    {
      ...guard(P.duesRead),
      schema: {
        tags,
        summary: 'Payments, newest first: by status, day received and/or student',
        querystring: FeePaymentQuerySchema,
        response: { 200: FeePaymentListSchema },
      },
    },
    (req) => pay.list(req.principal!, req.query),
  );

  r.post(
    '/payments',
    {
      ...guard(P.paymentCollect),
      schema: {
        tags,
        summary:
          'Take a payment at the counter (idempotent on idempotencyKey). Cash/UPI/card get a receipt at once; cheque/transfer wait to clear',
        body: FeePaymentInputSchema,
        response: { 201: FeePaymentSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return pay.collect(req.body, auditMeta(req));
    },
  );

  r.get(
    '/payments/:id',
    {
      ...guard(P.duesRead),
      schema: {
        tags,
        summary: 'One payment',
        params: FeeIdParamsSchema,
        response: { 200: FeePaymentSchema },
      },
    },
    (req) => pay.get(req.params.id),
  );

  r.get(
    '/payments/:id/receipt',
    {
      ...guard(P.duesRead),
      schema: {
        tags,
        summary: 'What a printed receipt shows (404 until the payment has a receipt number)',
        params: FeeIdParamsSchema,
        response: { 200: FeeReceiptSchema },
      },
    },
    (req) => pay.receipt(req.params.id),
  );

  r.post(
    '/payments/:id/clear',
    {
      ...guard(P.paymentCollect),
      schema: {
        tags,
        summary: 'A cheque or transfer has cleared: issue its receipt and apply it',
        params: FeeIdParamsSchema,
        response: { 200: FeePaymentSchema },
      },
    },
    (req) => pay.clear(req.params.id, auditMeta(req)),
  );

  r.post(
    '/payments/:id/bounce',
    {
      ...guard(P.paymentCollect),
      schema: {
        tags,
        summary: "A cheque or transfer didn't clear (it never counted)",
        params: FeeIdParamsSchema,
        body: FeePaymentBounceSchema,
        response: { 200: FeePaymentSchema },
      },
    },
    (req) => pay.bounce(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/payments/:id/cancel',
    {
      ...guard(P.receiptCancel),
      schema: {
        tags,
        summary: 'Cancel an issued receipt with a reason (number kept; dues owed again)',
        params: FeeIdParamsSchema,
        body: FeePaymentCancelSchema,
        response: { 200: FeePaymentSchema },
      },
    },
    (req) => pay.cancel(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/payments/:id/refund',
    {
      ...guard(P.receiptCancel),
      schema: {
        tags,
        summary: "Send a cancelled online receipt's refund to the gateway again (after it failed)",
        params: FeeIdParamsSchema,
        response: { 200: FeePaymentSchema },
      },
    },
    (req) => pay.retryRefund(req.params.id, auditMeta(req)),
  );

  /* ------------------------------------------------------------ cashbook */

  r.get(
    '/cashbook',
    {
      ...anyOf(P.cashbookRead, P.cashbookClose),
      schema: {
        tags,
        summary:
          "A day's cashbook (default today): your own book, earlier days still to close, and every collector's (cashbook readers)",
        querystring: CashbookQuerySchema,
        response: { 200: CashbookSchema },
      },
    },
    (req) => cash.view(req.principal!, req.query.day),
  );

  r.post(
    '/cashbook/cash-outs',
    {
      ...guard(P.cashbookClose),
      schema: {
        tags,
        summary: 'Cash leaving your drawer today: handed over or banked',
        body: CashOutInputSchema,
        response: { 200: CashbookSchema },
      },
    },
    (req) => cash.cashOut(req.principal!, req.body, auditMeta(req)),
  );

  r.post(
    '/cashbook/close',
    {
      ...guard(P.cashbookClose),
      schema: {
        tags,
        summary:
          "Close your day with the cash counted (a difference needs a reason and the principal's approval)",
        body: CashDayCloseSchema,
        response: { 200: CashbookSchema },
      },
    },
    (req) => cash.close(req.principal!, req.body, auditMeta(req)),
  );

  r.post(
    '/cashbook/closes/:id/approve',
    {
      ...guard(P.cashbookReopen),
      schema: {
        tags,
        summary: 'Accept a close with a cash difference (not your own)',
        params: FeeIdParamsSchema,
        body: CashDayApproveSchema,
        response: { 200: CashbookSchema },
      },
    },
    (req) => cash.approve(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/cashbook/closes/:id/reopen',
    {
      ...guard(P.cashbookReopen),
      schema: {
        tags,
        summary: "Reopen a collector's closed day (latest first; reason required)",
        params: FeeIdParamsSchema,
        body: CashDayReopenSchema,
        response: { 200: CashbookSchema },
      },
    },
    (req) => cash.reopen(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ late fines */

  r.post(
    '/students/:studentId/dues/:dueId/fine-waivers',
    {
      ...guard(P.fineWaive),
      schema: {
        tags,
        summary:
          "Waive all or part of a student's late fine on one installment (reason required; before or after it is charged)",
        params: FeeDueParamsSchema,
        body: FineWaiverSchema,
        response: { 200: FeeStudentDuesSchema },
      },
    },
    (req) =>
      dues.waiveFine(
        req.principal!,
        req.params.studentId,
        req.params.dueId,
        req.body,
        auditMeta(req),
      ),
  );

  /* ------------------------------------------------------------ parents */

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary:
          "A parent's view of their child's fees for a year: installments, late fines, receipts (flag fees.parent_view)",
        params: ChildFeesParamsSchema,
        querystring: FeeStructureQuerySchema,
        response: { 200: ChildFeesSchema },
      },
    },
    (req) => child.fees(req.principal!, req.params.studentId, req.query.yearId),
  );

  r.get(
    '/children/:studentId/receipts/:paymentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: "A receipt of the parent's child, as printed (no internal notes)",
        params: ChildReceiptParamsSchema,
        response: { 200: FeeReceiptSchema },
      },
    },
    (req) => child.receipt(req.principal!, req.params.studentId, req.params.paymentId),
  );

  /* ------------------------------------------------------------ reports */

  r.get(
    '/reports/collection',
    {
      ...guard(P.reportRead),
      schema: {
        tags,
        summary:
          'Collection between two days (IST, up to 366): by day, mode, collector, class and head; cancellations on their own day',
        querystring: CollectionQuerySchema,
        response: { 200: CollectionReportSchema },
      },
    },
    (req) => reports.collection(req.query.from, req.query.to),
  );

  r.get(
    '/reports/defaulters',
    {
      ...guard(P.reportRead),
      schema: {
        tags,
        summary:
          'Students owing on installments overdue by more than N days (default: late fine grace), with late fines',
        querystring: DefaultersQuerySchema,
        response: { 200: DefaultersReportSchema },
      },
    },
    (req) => reports.defaulters(req.principal!, req.query),
  );

  r.get(
    '/dashboard',
    {
      ...guard(P.reportRead),
      schema: {
        tags,
        summary:
          "The 'Fees today' tile: today's collection, overdue, next installment due, what is waiting",
        response: { 200: FeeDashboardSchema },
      },
    },
    (req) => reports.dashboard(req.principal!),
  );

  /* ------------------------------------------------------------ adjustments */

  r.get(
    '/adjustments',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove, P.duesRead),
      schema: {
        tags,
        summary: 'One-off charges and reductions of raised dues, newest first (up to 300)',
        querystring: FeeAdjustmentQuerySchema,
        response: { 200: FeeAdjustmentListSchema },
      },
    },
    (req) => adjust.list(req.principal!, req.query),
  );

  r.post(
    '/adjustments',
    {
      ...guard(P.adjustmentWrite),
      schema: {
        tags,
        summary:
          'Ask for a one-off charge (own due date) or a reduction of a raised due; applies once approved',
        body: FeeAdjustmentInputSchema,
        response: { 201: FeeAdjustmentSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return adjust.create(req.body, auditMeta(req));
    },
  );

  r.post(
    '/adjustments/:id/decide',
    {
      ...guard(P.adjustmentApprove),
      schema: {
        tags,
        summary: 'Approve or decline a charge or reduction (not your own)',
        params: FeeIdParamsSchema,
        body: FeeAdjustmentDecisionSchema,
        response: { 200: FeeAdjustmentSchema },
      },
    },
    (req) => adjust.decide(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/adjustments/:id/cancel',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove),
      schema: {
        tags,
        summary: 'Withdraw a charge or reduction still waiting for approval',
        params: FeeIdParamsSchema,
        response: { 200: FeeAdjustmentSchema },
      },
    },
    (req) => adjust.cancel(req.principal!, req.params.id, auditMeta(req)),
  );

  /* ------------------------------------------------------------ bank reconciliation */

  const Ok = z.object({ ok: z.boolean() });

  r.get(
    '/reconciliation',
    {
      ...guard(P.reconciliationRead),
      schema: {
        tags,
        summary:
          'Bank reconciliation: statements, credit lines (by status), and receipts / cash deposits not found on the statement',
        querystring: BankQuerySchema,
        response: { 200: BankViewSchema },
      },
    },
    (req) => bank.view(req.principal!, req.query.status),
  );

  r.post(
    '/reconciliation/statements',
    {
      ...guard(P.reconciliationResolve),
      bodyLimit: 4 * 1024 * 1024,
      schema: {
        tags,
        summary:
          "Upload the bank's statement (CSV / Excel export): credits kept once each, then matched by reference and amount",
        body: BankUploadSchema,
        response: { 200: BankUploadResultSchema },
      },
    },
    (req) => bank.upload(req.body.fileName, req.body.file, auditMeta(req)),
  );

  r.post(
    '/reconciliation/rematch',
    {
      ...guard(P.reconciliationResolve),
      schema: {
        tags,
        summary: 'Try automatic matching again',
        response: { 200: z.object({ autoMatched: z.number().int() }) },
      },
    },
    (req) => bank.rematch(auditMeta(req)),
  );

  r.post(
    '/reconciliation/lines/:id/match',
    {
      ...guard(P.reconciliationResolve),
      schema: {
        tags,
        summary:
          'Match a statement line to receipts / cash deposits (must add up; online and card batches may be short by charges)',
        params: FeeIdParamsSchema,
        body: BankMatchSchema,
        response: { 200: Ok },
      },
    },
    (req) => bank.match(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/reconciliation/lines/:id/reopen',
    {
      ...guard(P.reconciliationResolve),
      schema: {
        tags,
        summary: 'Undo a match or an explanation',
        params: FeeIdParamsSchema,
        response: { 200: Ok },
      },
    },
    (req) => bank.reopen(req.params.id, auditMeta(req)),
  );

  r.post(
    '/reconciliation/lines/:id/explain',
    {
      ...guard(P.reconciliationResolve),
      schema: {
        tags,
        summary: "Explain a credit that isn't fee money (note required)",
        params: FeeIdParamsSchema,
        body: BankExplainSchema,
        response: { 200: Ok },
      },
    },
    (req) => bank.explainLine(req.params.id, req.body.note, auditMeta(req)),
  );

  r.post(
    '/reconciliation/items/explain',
    {
      ...guard(P.reconciliationResolve),
      schema: {
        tags,
        summary: "Explain a receipt or cash deposit that won't be on the statement (note required)",
        body: BankItemExplainSchema,
        response: { 200: Ok },
      },
    },
    (req) => bank.explainItem(req.body, auditMeta(req)),
  );

  /* ------------------------------------------------------------ opening balances */

  r.get(
    '/opening-balances',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove, P.duesRead),
      schema: {
        tags,
        summary: 'Opening balance batches (imported through Data tools), newest first',
        response: { 200: OpeningBatchListSchema },
      },
    },
    (req) => opening.list(req.principal!),
  );

  r.patch(
    '/opening-balances/:id',
    {
      ...guard(P.adjustmentWrite),
      schema: {
        tags,
        summary: "Set when a waiting batch's owed amounts fall due (within its year)",
        params: FeeIdParamsSchema,
        body: OpeningBatchPatchSchema,
        response: { 200: OpeningBatchSchema },
      },
    },
    (req) => opening.setDueOn(req.params.id, req.body.dueOn, auditMeta(req)),
  );

  r.post(
    '/opening-balances/:id/decide',
    {
      ...guard(P.adjustmentApprove),
      schema: {
        tags,
        summary:
          'Approve (apply: owed → Opening balance due, never fined; credit → credit) or decline a batch',
        params: FeeIdParamsSchema,
        body: FeeAdjustmentDecisionSchema,
        response: { 200: OpeningBatchSchema },
      },
    },
    (req) => opening.decide(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/opening-balances/:id/cancel',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove),
      schema: {
        tags,
        summary: 'Withdraw a batch still waiting for approval',
        params: FeeIdParamsSchema,
        response: { 200: OpeningBatchSchema },
      },
    },
    (req) => opening.cancel(req.principal!, req.params.id, auditMeta(req)),
  );

  /* ------------------------------------------------------------ credit refunds */

  r.get(
    '/refunds',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove, P.paymentCollect),
      schema: {
        tags,
        summary: 'Refunds of advance credit, newest first (up to 300)',
        querystring: CreditRefundQuerySchema,
        response: { 200: CreditRefundListSchema },
      },
    },
    (req) => creditRefunds.list(req.principal!, req.query),
  );

  r.post(
    '/refunds',
    {
      ...guard(P.adjustmentWrite),
      schema: {
        tags,
        summary:
          "Ask to refund a student's advance credit (cash or bank transfer); the principal approves",
        body: CreditRefundInputSchema,
        response: { 201: CreditRefundSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      return creditRefunds.create(req.body, auditMeta(req));
    },
  );

  r.post(
    '/refunds/:id/decide',
    {
      ...guard(P.adjustmentApprove),
      schema: {
        tags,
        summary: 'Approve (sets the credit aside) or decline a credit refund (not your own)',
        params: FeeIdParamsSchema,
        body: FeeAdjustmentDecisionSchema,
        response: { 200: CreditRefundSchema },
      },
    },
    (req) => creditRefunds.decide(req.principal!, req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/refunds/:id/pay',
    {
      ...guard(P.paymentCollect),
      schema: {
        tags,
        summary:
          'Pay an approved credit refund: cash out of your day book, or a bank transfer (reference required)',
        params: FeeIdParamsSchema,
        body: CreditRefundPaySchema,
        response: { 200: CreditRefundSchema },
      },
    },
    (req) => creditRefunds.pay(req.params.id, req.body, auditMeta(req)),
  );

  r.post(
    '/refunds/:id/cancel',
    {
      ...anyOf(P.adjustmentWrite, P.adjustmentApprove),
      schema: {
        tags,
        summary:
          'Withdraw a credit refund not paid yet (approved ones: principal; credit comes back)',
        params: FeeIdParamsSchema,
        response: { 200: CreditRefundSchema },
      },
    },
    (req) => creditRefunds.cancel(req.principal!, req.params.id, auditMeta(req)),
  );

  /* ------------------------------------------------------------ year end */

  r.get(
    '/carry-forward',
    {
      ...guard(P.duesRaise),
      schema: {
        tags,
        summary:
          'What each student of a year owes or holds as credit, and whether it can move to the next year',
        querystring: CarryQuerySchema,
        response: { 200: CarryPreviewSchema },
      },
    },
    (req) => carry.preview(req.query.fromYearId, req.query.toYearId),
  );

  r.post(
    '/carry-forward',
    {
      ...guard(P.duesRaise),
      schema: {
        tags,
        summary:
          'Carry balances into the next year: dues as "Previous year dues", credit as credit; the old year closes at zero',
        body: CarryInputSchema,
        response: { 200: CarryResultSchema },
      },
    },
    (req) => carry.run(req.body.fromYearId, req.body.toYearId, auditMeta(req)),
  );

  /* ------------------------------------------------------------ reminders */

  r.post(
    '/reminders',
    {
      ...guard(P.reminderSend),
      schema: {
        tags,
        summary:
          "Remind these students' parents in the app about what is overdue (at most once in 7 days per child; needs fees.parent_view)",
        body: ReminderSendSchema,
        response: { 200: ReminderResultSchema },
      },
    },
    (req) => reminders.sendNow(req.body.studentIds, auditMeta(req)),
  );

  /* ------------------------------------------------------------ online payments */

  r.get(
    '/online/settings',
    {
      ...guard(P.gatewayManage),
      schema: {
        tags,
        summary: "The school's payment gateway: provider, key id, convenience fee (never secrets)",
        response: { 200: OnlineSettingsSchema },
      },
    },
    () => gateway.settings(),
  );

  r.put(
    '/online/settings',
    {
      ...guard(P.gatewayManage),
      schema: {
        tags,
        summary:
          'Save the gateway keys (secrets sealed at rest; blank keeps the saved one) and the convenience fee',
        body: OnlineSettingsPutSchema,
        response: { 200: OnlineSettingsSchema },
      },
    },
    (req) => gateway.put(req.body, auditMeta(req)),
  );

  r.post(
    '/online/settings/check',
    {
      ...guard(P.gatewayManage),
      schema: {
        tags,
        summary: 'Try the saved keys against the gateway',
        response: { 200: OnlineKeyCheckSchema },
      },
    },
    () => gateway.check(),
  );

  r.get(
    '/online/orders',
    {
      ...anyOf(P.paymentCollect, P.reportRead),
      schema: {
        tags,
        summary: 'Online payment attempts, newest first: started, paid, failed or mismatched',
        querystring: OnlineOrderQuerySchema,
        response: { 200: OnlineOrderListSchema },
      },
    },
    (req) => online.list(req.query),
  );

  r.get(
    '/children/:studentId/online',
    {
      ...guard(P.childPay),
      schema: {
        tags,
        summary: 'Ways a parent can pay online now (whole installments, oldest first)',
        params: ChildFeesParamsSchema,
        querystring: FeeStructureQuerySchema,
        response: { 200: ChildOnlineSchema.nullable() },
      },
    },
    async (req) => {
      const f = await child.fees(req.principal!, req.params.studentId, req.query.yearId);
      return f.online;
    },
  );

  r.post(
    '/children/:studentId/online-orders',
    {
      ...guard(P.childPay),
      schema: {
        tags,
        summary:
          'Start paying online: a gateway order for every owed installment up to one (idempotent on idempotencyKey)',
        params: ChildFeesParamsSchema,
        body: OnlineOrderInputSchema,
        response: { 201: OnlineCheckoutSchema },
      },
    },
    async (req, reply) => {
      reply.code(201);
      // The parent's browser comes back to the web app it paid from (an allowed origin only).
      const api = `${req.protocol}://${req.host}`;
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : null;
      const web =
        origin && (origin === api || ctx.config.CORS_ORIGINS.includes(origin)) ? origin : api;
      return online.start(req.principal!, req.params.studentId, req.body, { web, api });
    },
  );

  r.post(
    '/children/:studentId/online-orders/:orderId/confirm',
    {
      config: { worksReadOnly: true }, // the parent has already paid
      ...guard(P.childPay),
      schema: {
        tags,
        summary:
          "The checkout's success callback: verified with the gateway, then the receipt is issued",
        params: OnlineOrderParamsSchema,
        body: OnlineConfirmSchema,
        response: { 200: OnlineOrderResultSchema },
      },
    },
    (req) =>
      online.confirm(
        req.principal!,
        req.params.studentId,
        req.params.orderId,
        req.body,
        auditMeta(req),
      ),
  );

  r.get(
    '/children/:studentId/online-orders/:orderId',
    {
      ...guard(P.childPay),
      schema: {
        tags,
        summary: 'Where an online payment is (after checkout)',
        params: OnlineOrderParamsSchema,
        response: { 200: OnlineOrderResultSchema },
      },
    },
    (req) => online.status(req.principal!, req.params.studentId, req.params.orderId),
  );

  // The page where app parents pay in their browser (ADR-031). No session: the school comes from
  // the URL and the one-time secret from the body.
  const schoolFromUrl = async (req: FastifyRequest) => {
    const s = await ctx.schools.bySlug((req.params as { school: string }).school.toLowerCase());
    if (s?.status !== 'active') throw errors.notFound('School');
    tenant.store()!.schoolId = s.id;
  };
  const payLimit = { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' };

  r.post(
    '/online/pay/:school/open',
    {
      config: { rateLimit: payLimit },
      onRequest: [schoolFromUrl],
      schema: {
        tags,
        summary: 'Public: open the app’s payment link (once, within 10 minutes)',
        security: [],
        params: PayLinkParamsSchema,
        body: PayLinkOpenSchema,
        response: { 200: PayLinkCheckoutSchema },
      },
    },
    (req) => online.openLink(req.body.token),
  );

  r.post(
    '/online/pay/:school/confirm',
    {
      config: { rateLimit: payLimit, worksReadOnly: true }, // the parent has already paid
      onRequest: [schoolFromUrl],
      schema: {
        tags,
        summary: 'Public: the checkout on the payment link’s page ended; verify with the gateway',
        security: [],
        params: PayLinkParamsSchema,
        body: PayLinkConfirmSchema,
        response: { 200: PayLinkStatusSchema },
      },
    },
    (req) => online.confirmLink(req.body, auditMeta(req)),
  );

  // Gateway webhooks: no session; the school comes from the URL and the body must be signed
  // with that school's webhook secret. The raw body is kept for the signature.
  await app.register(async (hooks) => {
    hooks.removeContentTypeParser('application/json');
    hooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) =>
      done(null, body),
    );
    hooks.withTypeProvider<ZodTypeProvider>().post(
      '/online/webhooks/:provider/:school',
      {
        config: { worksReadOnly: true }, // money already on its way
        onRequest: [
          async (req: FastifyRequest) => {
            const { school } = req.params as { school: string };
            const s = await ctx.schools.bySlug(school);
            tenant.store()!.schoolId = s?.status === 'active' ? s.id : null;
          },
        ],
        bodyLimit: 256 * 1024,
        schema: {
          tags,
          summary: 'Payment gateway webhook (signed; stored once per event id, then processed)',
          security: [],
          params: z.object({
            provider: z.enum(['razorpay', 'cashfree', 'phonepe']),
            school: z.string().max(40),
          }),
          response: { 200: z.object({ ok: z.boolean() }) },
        },
      },
      (req) => online.webhook(req.params.provider, String(req.body ?? ''), req.headers),
    );
  });
}
