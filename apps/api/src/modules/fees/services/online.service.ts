import {
  FEES_FLAGS,
  FEES_PERMISSIONS,
  onlineFeeFor,
  todayIst,
  type ChildOnline,
  type GatewayProvider,
  type OnlineCheckout,
  type OnlineConfirmSchema,
  type OnlineFeeRule,
  type OnlineOrderInputSchema,
  type OnlineOrderList,
  type OnlineOrderQuerySchema,
  type OnlineOrderResult,
  type OnlineOrderStatus,
  type OnlinePayOption,
  type PayLinkCheckout,
  type PayLinkConfirmSchema,
} from '@usms/shared';
import { createHash, randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { getSchoolContact, listAcademicYears } from '../../core-settings/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { guardianContact, isGuardianOf, studentsInYear } from '../../students/index.js';
import { GatewayError, type GatewayEvent, type PaymentGateway } from '../integrations/index.js';
import { finesRepo } from '../repo/fines.repo.js';
import { onlineRepo, type OrderRow } from '../repo/online.repo.js';
import { paymentsRepo } from '../repo/payments.repo.js';
import { gatewayService } from './gateway.service.js';
import { paymentsService } from './payments.service.js';
import { dueOutstanding, fineExempt, fineOutstanding, fineRule, wouldBeFine } from './settle.js';

type Start = z.output<typeof OnlineOrderInputSchema>;
type Confirm = z.output<typeof OnlineConfirmSchema>;
type Query = z.output<typeof OnlineOrderQuerySchema>;
/** Where the parent's browser and the gateway's events come back to (from the request). */
export interface Origins {
  web: string;
  api: string;
}

const LIST_LIMIT = 200;
/** The app's link to pay in the browser (ADR-031): opened once within minutes, then confirmed. */
const LINK_OPENS_MS = 10 * 60_000;
const LINK_CONFIRMS_MS = 2 * 60 * 60_000;
const linkHash = (token: string) => createHash('sha256').update(token).digest('hex');
const linkGone = () =>
  new AppError(
    'NOT_FOUND',
    404,
    'This payment link was already used or is too old. Go back to the app and tap Pay again.',
  );
/** Published when an admission form fee is paid online: `{ applicationId, paymentId }`. */
export const FORM_FEE_PAID = 'fees.form_fee.paid';
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const gatewayDown = (e: GatewayError) =>
  new AppError('CONFLICT', 409, `The payment gateway didn't answer: ${e.message}`);
/** Start of an IST day as an instant. */
const istStart = (iso: string) => new Date(`${iso}T00:00:00+05:30`);

/**
 * Online payments by parents (fees slice 11, flag `fees.online_payments`; rules in fees.md
 * §13). A parent pays **whole installments**, oldest first, with their late fines as of today,
 * plus the school's convenience fee if it charges one. The gateway's order is for that exact
 * total. The money counts only once the gateway confirms it (checkout callback with a valid
 * signature, or for Cashfree / PhonePe PG the order's payment looked up, then the payment
 * fetched from the gateway; or a signed webhook), and then becomes
 * a receipt that pays the oldest dues first like any other (fees changed meanwhile → the rest
 * is advance credit). Completion is idempotent per order.
 */
export function onlineService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const gw = gatewayService(ctx);
  const pay = paymentsService(ctx);

  async function yearOf(yearId?: string) {
    const years = await listAcademicYears(ctx.db);
    const y = yearId ? years.find((x) => x.id === yearId) : years.find((x) => x.isCurrent);
    if (!y) throw errors.notFound('Academic year');
    return y;
  }

  /** Cumulative ways to pay: installments 1..n of what is owed (dues + late fine today). */
  async function options(
    studentId: string,
    yearId: string,
    feeRule: OnlineFeeRule | null,
  ): Promise<OnlinePayOption[]> {
    const rule = await fineRule(ctx, ctx.db);
    const exempt = rule ? await fineExempt(ctx.db, rule, studentId, yearId) : true;
    const today = todayIst();
    const out: OnlinePayOption[] = [];
    let duesPaise = 0;
    const names: string[] = [];
    for (const d of await finesRepo.duesOf(ctx.db, studentId, yearId)) {
      const owed = dueOutstanding(d);
      const fine = d.fines.length
        ? fineOutstanding(d)
        : owed > 0 && rule && !exempt
          ? (wouldBeFine(d, rule, today)?.net ?? 0)
          : 0;
      if (owed + fine <= 0) continue;
      duesPaise += owed + fine;
      names.push(d.name);
      const feePaise = onlineFeeFor(feeRule, duesPaise);
      out.push({
        dueId: d.id,
        installments: [...names],
        dueNow: ymd(d.dueOn) <= today,
        duesPaise,
        feePaise,
        totalPaise: duesPaise + feePaise,
      });
    }
    return out;
  }

  async function guardParent(who: Principal, studentId: string) {
    if (!ctx.registry.flag(FEES_FLAGS.parentView) || !ctx.registry.flag(FEES_FLAGS.onlinePayments))
      throw new AppError('FORBIDDEN', 403, "The school doesn't take fees online yet.");
    if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
  }

  const result = (o: OrderRow): OnlineOrderResult => ({
    id: o.id,
    status: o.status as OnlineOrderStatus,
    receipt:
      o.paymentId && o.payment?.receiptNo
        ? { paymentId: o.paymentId, receiptNo: o.payment.receiptNo }
        : null,
    failureReason: o.failureReason,
  });

  async function checkout(
    o: OrderRow,
    firstName: string,
    keyId: string,
    sandbox: boolean,
  ): Promise<OnlineCheckout> {
    const school = await getSchoolContact(ctx.db, ctx.config.SCHOOL_NAME);
    const installments = o.installments as string[];
    return {
      orderId: o.id,
      provider: o.provider as GatewayProvider,
      duesPaise: o.duesPaise,
      feePaise: o.feePaise,
      totalPaise: o.totalPaise,
      installments,
      checkout: {
        keyId,
        token: o.checkoutToken,
        sandbox,
        providerOrderId: o.providerOrderId,
        amountPaise: o.totalPaise,
        currency: 'INR',
        name: school.name,
        description: o.forText ?? `Fees for ${firstName}: ${installments.join(', ')}`,
      },
      payPath: null,
    };
  }

  /** A fresh link for an order. Its secret sits after the `#`, which browsers never send or log. */
  async function payPath(o: OrderRow, slug: string) {
    if (o.status === 'paid') throw errors.conflict('This payment is already done.');
    const token = randomBytes(32).toString('base64url');
    const until = new Date(Date.now() + LINK_OPENS_MS);
    await onlineRepo.setPayLink(ctx.db, o.id, linkHash(token), until);
    return `/pay/${slug}#${token}`;
  }

  /**
   * The gateway has the money for an order: record the receipt once. A paid order is left
   * alone; an amount that doesn't match the order is kept for staff to look at, not counted.
   */
  async function complete(
    orderId: string,
    p: { paymentId: string; amountPaise: number; method: string | null },
    meta: AuditRequestMeta,
  ) {
    const first = await onlineRepo.order(ctx.db, orderId);
    if (!first || first.status === 'paid') return;
    const numbering = await pay.yearContext(first.academicYearId);
    const isForm = first.purpose === 'admission_form';
    const done = await ctx.db.$transaction(async (tx) => {
      if (first.studentId) await paymentsRepo.lockStudent(tx, first.studentId);
      else await paymentsRepo.lockApplication(tx, first.applicationId!);
      const o = (await onlineRepo.order(tx, orderId))!;
      if (o.status === 'paid') return null;
      if (p.amountPaise !== o.totalPaise) {
        await onlineRepo.moveOrder(tx, o.id, ['created', 'failed'], {
          status: 'mismatch',
          providerPaymentId: p.paymentId,
          failureReason: `The gateway took ${p.amountPaise} paise for an order of ${o.totalPaise}.`,
        });
        await ctx.audit.record(tx, meta, {
          action: 'fees.online.mismatch',
          entity: 'fee_online_order',
          entityId: o.id,
          after: { expected: o.totalPaise, got: p.amountPaise, providerPaymentId: p.paymentId },
        });
        return null;
      }
      const payment = await pay.recordOnline(tx, numbering, {
        studentId: o.studentId,
        ...(isForm
          ? {
              form: {
                applicationId: o.applicationId!,
                receivedFrom: o.receivedFrom,
                forText: o.forText!,
              },
            }
          : {}),
        yearId: o.academicYearId,
        amountPaise: o.duesPaise,
        feePaise: o.feePaise,
        gateway: o.provider,
        gatewayMethod: p.method,
        reference: p.paymentId,
        idempotencyKey: o.id,
        actorId: meta.actorId,
      });
      // A failed attempt can still succeed later (the parent retried in the same checkout).
      await onlineRepo.moveOrder(tx, o.id, ['created', 'failed', 'mismatch'], {
        status: 'paid',
        paymentId: payment.id,
        providerPaymentId: p.paymentId,
        failureReason: null,
        paidAt: new Date(),
      });
      await ctx.audit.record(tx, meta, {
        action: 'fees.online.paid',
        entity: 'fee_payment',
        entityId: payment.id,
        after: {
          orderId: o.id,
          studentId: o.studentId,
          ...(isForm ? { applicationId: o.applicationId } : {}),
          yearId: o.academicYearId,
          amountPaise: o.duesPaise,
          feePaise: o.feePaise,
          receiptNo: payment.receiptNo,
          gateway: o.provider,
          providerPaymentId: p.paymentId,
        },
      });
      if (isForm) {
        // Admissions makes the application from its waiting form (admissions.md §13 (30)).
        await ctx.events.publish(tx, FORM_FEE_PAID, {
          applicationId: o.applicationId!,
          paymentId: payment.id,
        });
        return payment.id;
      }
      await notify(tx, {
        userIds: [o.userId!],
        type: 'fees.paid_online',
        title: words('Fee payment received'),
        body: `Receipt ${payment.receiptNo} for ${(o.installments as string[]).join(', ')}.`,
        link: `/family/receipts/${o.studentId}/${payment.id}`,
        dedupeKey: `fees.paid_online:${o.id}`,
      });
      return payment.id;
    });
    if (done) changed();
  }

  async function failed(orderId: string, reason: string | null, paymentId: string | null) {
    const moved = await onlineRepo.moveOrder(ctx.db, orderId, ['created'], {
      status: 'failed',
      failureReason: reason ?? 'The payment did not go through.',
      ...(paymentId ? { providerPaymentId: paymentId } : {}),
    });
    if (moved) changed();
  }

  /** Apply a verified gateway event (webhook). */
  async function apply(event: GatewayEvent, provider: string) {
    const meta: AuditRequestMeta = {
      actorId: null,
      actorRole: 'gateway',
      ip: null,
      ua: null,
      requestId: null,
    };
    if (event.kind === 'captured' || event.kind === 'failed') {
      const o = await onlineRepo.orderByProvider(ctx.db, provider, event.orderId);
      if (!o) return; // Not one of ours (another app on the same gateway account).
      if (event.kind === 'captured')
        await complete(
          o.id,
          { paymentId: event.paymentId, amountPaise: event.amountPaise, method: event.method },
          meta,
        );
      else await failed(o.id, event.reason, event.paymentId);
      return;
    }
    if (event.kind === 'refund') {
      const r = await onlineRepo.refundForEvent(ctx.db, event.refundId, event.paymentId);
      if (!r || r.status === 'processed') return;
      await onlineRepo.updateRefund(ctx.db, r.id, {
        providerRefundId: event.refundId,
        status: event.status,
        failureReason: event.reason,
      });
      changed();
    }
  }

  return {
    /** What the parent's Fees card offers (null: the school doesn't take fees online). */
    async forChild(who: Principal, studentId: string, yearId: string): Promise<ChildOnline | null> {
      if (!who.permissions.has(FEES_PERMISSIONS.childPay) || !(await gw.live())) return null;
      const a = (await gw.account())!;
      const feeRule = (a.onlineFee as OnlineFeeRule | null) ?? null;
      return {
        provider: a.provider as GatewayProvider,
        feeRule,
        options: await options(studentId, yearId, feeRule),
      };
    },

    /** Start paying: a gateway order for whole installments up to `upToDueId`. */
    async start(
      who: Principal,
      studentId: string,
      body: Start,
      origins: Origins,
    ): Promise<OnlineCheckout> {
      await guardParent(who, studentId);
      const year = await yearOf(body.yearId);
      const s = (await studentsInYear(ctx.db, [studentId], year.id)).get(studentId);
      if (!s) throw errors.notFound('Student');
      const firstName = s.name.split(' ')[0] ?? s.name;
      const { gateway, onlineFee } = await gw.gateway();
      const keyId = (await gw.account())!.keyId;

      const slug = (await ctx.schools.byId(tenant.requireSchoolId()))?.slug ?? '';
      const answer = async (o: OrderRow): Promise<OnlineCheckout> => ({
        ...(await checkout(o, firstName, keyId, gateway.sandbox)),
        payPath: body.browser ? await payPath(o, slug) : null,
      });

      const replay = await onlineRepo.orderByKey(ctx.db, body.idempotencyKey);
      if (replay) {
        if (replay.studentId !== studentId || replay.userId !== who.userId)
          throw errors.conflict('This payment key was already used.');
        return answer(replay);
      }
      const pick = (await options(studentId, year.id, onlineFee)).find(
        (o) => o.dueId === body.upToDueId,
      );
      if (!pick)
        throw errors.conflict('The fees changed since you opened this page. Reload and try again.');

      let providerOrderId: string;
      let checkoutToken: string | null;
      // Ours and unique per attempt; Cashfree and PhonePe use it as the order id.
      const ref = `fee_${body.idempotencyKey.replace(/-/g, '')}`;
      const contact = await guardianContact(ctx.db, who.userId, studentId);
      try {
        const made = await gateway.createOrder({
          amountPaise: pick.totalPaise,
          ref,
          notes: { studentId, yearId: year.id, attempt: body.idempotencyKey },
          customer: {
            id: who.userId.replace(/-/g, ''),
            phone: contact?.phone ?? null,
            name: contact?.name ?? null,
          },
          returnUrl: body.browser
            ? `${origins.web}/pay/${slug}?back=1`
            : `${origins.web}/family?paid=${encodeURIComponent(ref)}`,
          notifyUrl: `${origins.api}/api/v1/fees/online/webhooks/${gateway.provider}/${slug}`,
        });
        providerOrderId = made.orderId;
        checkoutToken = made.checkoutToken;
      } catch (e) {
        if (e instanceof GatewayError) throw gatewayDown(e);
        throw e;
      }
      let order: OrderRow;
      try {
        const created = await onlineRepo.createOrder(ctx.db, {
          studentId,
          yearId: year.id,
          userId: who.userId,
          idempotencyKey: body.idempotencyKey,
          provider: gateway.provider,
          providerOrderId,
          checkoutToken,
          installments: pick.installments,
          duesPaise: pick.duesPaise,
          feePaise: pick.feePaise,
          totalPaise: pick.totalPaise,
        });
        order = (await onlineRepo.order(ctx.db, created.id))!;
      } catch (e) {
        // Same attempt raced in: hand back the one that won (the spare gateway order is unused).
        if (!isUniqueViolation(e)) throw e;
        const won = await onlineRepo.orderByKey(ctx.db, body.idempotencyKey);
        if (!won) throw e;
        order = won;
      }
      changed();
      return answer(order);
    },

    /**
     * The checkout says it's paid: check the signature, then ask the gateway (never trust the
     * browser for the amount). Captured → receipt now; still processing → the webhook finishes.
     */
    async confirm(
      who: Principal,
      studentId: string,
      orderId: string,
      body: Confirm,
      meta: AuditRequestMeta,
    ): Promise<OnlineOrderResult> {
      await guardParent(who, studentId);
      const o = await onlineRepo.order(ctx.db, orderId);
      if (!o || o.studentId !== studentId) throw errors.notFound('Payment');
      return confirmOrder(o, body, meta);
    },

    /** The page behind the app's link (no sign-in): what to pay, without the child's name. */
    async openLink(token: string): Promise<PayLinkCheckout> {
      if (!ctx.registry.flag(FEES_FLAGS.onlinePayments)) throw linkGone();
      const hash = linkHash(token);
      if (!(await onlineRepo.openPayLink(ctx.db, hash, new Date()))) throw linkGone();
      const o = (await onlineRepo.orderByPayLink(ctx.db, hash))!;
      if (o.status === 'paid') throw errors.conflict('This payment is already done.');
      const { gateway } = await gw.gateway();
      if (gateway.provider !== o.provider)
        throw errors.conflict('The school changed its payment gateway. Start the payment again.');
      const keyId = (await gw.account())!.keyId;
      const c = await checkout(o, '', keyId, gateway.sandbox);
      return {
        provider: c.provider,
        totalPaise: c.totalPaise,
        checkout: { ...c.checkout, description: 'School fees' },
      };
    },

    /** The checkout on that page ended. The receipt itself is only for the signed-in parent. */
    async confirmLink(
      { token, ...body }: z.output<typeof PayLinkConfirmSchema>,
      meta: AuditRequestMeta,
    ): Promise<{ status: OnlineOrderStatus }> {
      const o = await onlineRepo.orderByPayLink(ctx.db, linkHash(token));
      if (!o || o.payLinkOpenedAt!.getTime() < Date.now() - LINK_CONFIRMS_MS) throw linkGone();
      return { status: (await confirmOrder(o, body, meta)).status };
    },

    /** Whether the school takes admission form fees online now (flag + a ready gateway). */
    async formFeeLive(): Promise<{
      provider: GatewayProvider;
      feeRule: OnlineFeeRule | null;
    } | null> {
      if (!ctx.registry.flag(FEES_FLAGS.onlinePayments)) return null;
      const a = await gw.account();
      if (!a || !gw.ready(a)) return null;
      return {
        provider: a.provider as GatewayProvider,
        feeRule: (a.onlineFee as OnlineFeeRule | null) ?? null,
      };
    },

    /**
     * A gateway order for an admission form fee (admissions slice 7): one per application (a
     * retry hands back the same order), the school's convenience fee on top (§13 (37)).
     */
    async startFormFee(
      f: {
        applicationId: string;
        yearId: string;
        amountPaise: number;
        forText: string;
        receivedFrom: string;
        phone: string;
      },
      origins: Origins,
      returnPath: string,
    ): Promise<OnlineCheckout> {
      const { gateway, onlineFee } = await gw.gateway();
      const keyId = (await gw.account())!.keyId;
      const replay = await onlineRepo.orderByApplication(ctx.db, f.applicationId);
      if (replay) return checkout(replay, f.forText, keyId, gateway.sandbox);
      const feePaise = onlineFeeFor(onlineFee, f.amountPaise);
      const ref = `adm_${f.applicationId.replace(/-/g, '')}`;
      const slug = (await ctx.schools.byId(tenant.requireSchoolId()))?.slug ?? '';
      let made: Awaited<ReturnType<PaymentGateway['createOrder']>>;
      try {
        made = await gateway.createOrder({
          amountPaise: f.amountPaise + feePaise,
          ref,
          notes: { applicationId: f.applicationId, yearId: f.yearId },
          customer: { id: ref, phone: f.phone, name: f.receivedFrom },
          returnUrl: `${origins.web}${returnPath}`,
          notifyUrl: `${origins.api}/api/v1/fees/online/webhooks/${gateway.provider}/${slug}`,
        });
      } catch (e) {
        if (e instanceof GatewayError) throw gatewayDown(e);
        throw e;
      }
      let order: OrderRow;
      try {
        const created = await onlineRepo.createOrder(ctx.db, {
          studentId: null,
          userId: null,
          purpose: 'admission_form',
          applicationId: f.applicationId,
          receivedFrom: f.receivedFrom,
          forText: f.forText,
          yearId: f.yearId,
          idempotencyKey: f.applicationId,
          provider: gateway.provider,
          providerOrderId: made.orderId,
          checkoutToken: made.checkoutToken,
          installments: [f.forText],
          duesPaise: f.amountPaise,
          feePaise,
          totalPaise: f.amountPaise + feePaise,
        });
        order = (await onlineRepo.order(ctx.db, created.id))!;
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const won = await onlineRepo.orderByApplication(ctx.db, f.applicationId);
        if (!won) throw e;
        order = won;
      }
      changed();
      return checkout(order, f.forText, keyId, gateway.sandbox);
    },

    /** The parent's checkout ended on the public form: check it with the gateway. */
    async confirmFormFee(applicationId: string, body: Confirm, meta: AuditRequestMeta) {
      const o = await onlineRepo.orderByApplication(ctx.db, applicationId);
      if (!o) throw errors.notFound('Payment');
      return confirmOrder(o, body, meta);
    },

    /** The form fee order of an application, if any. */
    async formFeeStatus(applicationId: string): Promise<OnlineOrderResult | null> {
      const o = await onlineRepo.orderByApplication(ctx.db, applicationId);
      return o ? result(o) : null;
    },

    /** Status of an order (the parent's page polls after checkout). */
    async status(who: Principal, studentId: string, orderId: string) {
      await guardParent(who, studentId);
      const o = await onlineRepo.order(ctx.db, orderId);
      if (!o || o.studentId !== studentId) throw errors.notFound('Payment');
      return result(o);
    },

    /**
     * A gateway webhook for this school (tenant set by the route). Verify → store once →
     * process. A processing error is kept on the event and answered 500 so the gateway retries.
     */
    async webhook(
      provider: string,
      rawBody: string,
      headers: Record<string, string | string[] | undefined>,
    ) {
      const a = await gw.account();
      if (!a || a.provider !== provider || !gw.ready(a))
        throw new AppError('NOT_FOUND', 404, 'No such gateway account');
      const { gateway } = await gw.gateway();
      const parsed = gateway.parseWebhook(rawBody, headers);
      if (!parsed) throw new AppError('UNAUTHENTICATED', 401, 'Signature does not match');
      const ev = await onlineRepo.storeEvent(ctx.db, {
        provider,
        eventId: parsed.eventId,
        type: parsed.type,
        payload: parsed.payload as object,
      });
      if (ev.processedAt) return { ok: true };
      try {
        await apply(parsed.event, provider);
      } catch (e) {
        await onlineRepo.eventDone(ctx.db, ev.id, e instanceof Error ? e.message : 'failed');
        throw e;
      }
      await onlineRepo.eventDone(ctx.db, ev.id, null);
      return { ok: true };
    },

    /** Online attempts for staff: started, paid, failed, mismatched. */
    async list(q: Query): Promise<OnlineOrderList> {
      const next = (iso: string) => {
        const d = new Date(`${iso}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + 1);
        return ymd(d);
      };
      const rows = await onlineRepo.listOrders(
        ctx.db,
        {
          status: q.status,
          from: q.on ? istStart(q.on) : undefined,
          to: q.on ? istStart(next(q.on)) : undefined,
        },
        LIST_LIMIT,
      );
      const today = todayIst();
      const byYear = new Map<string, string[]>();
      for (const r of rows)
        if (r.studentId)
          byYear.set(r.academicYearId, [...(byYear.get(r.academicYearId) ?? []), r.studentId]);
      const students = new Map<string, Awaited<ReturnType<typeof studentsInYear>>>();
      for (const [yearId, ids] of byYear)
        students.set(yearId, await studentsInYear(ctx.db, ids, yearId));
      return {
        data: rows.map((r) => {
          const s = r.studentId ? students.get(r.academicYearId)?.get(r.studentId) : undefined;
          return {
            id: r.id,
            student: r.studentId
              ? {
                  id: r.studentId,
                  name: s?.name ?? 'Unknown student',
                  admissionNo: s?.admissionNo ?? '',
                  classLabel: s?.placement
                    ? `${s.placement.classLabel} ${s.placement.sectionName}`
                    : null,
                }
              : null,
            provider: r.provider as GatewayProvider,
            installments: r.installments as string[],
            duesPaise: r.duesPaise,
            feePaise: r.feePaise,
            totalPaise: r.totalPaise,
            status: r.status as OnlineOrderStatus,
            abandoned: r.status === 'created' && todayIst(r.createdAt) < today,
            providerOrderId: r.providerOrderId,
            providerPaymentId: r.providerPaymentId,
            receipt:
              r.paymentId && r.payment?.receiptNo
                ? { paymentId: r.paymentId, receiptNo: r.payment.receiptNo }
                : null,
            failureReason: r.failureReason,
            createdAt: r.createdAt.toISOString(),
            paidAt: r.paidAt?.toISOString() ?? null,
          };
        }),
      };
    },
  };

  /** Confirm an order after checkout (signature or a lookup), then report where it stands. */
  async function confirmOrder(o: OrderRow, body: Confirm, meta: AuditRequestMeta) {
    if (o.status === 'paid') return result(o);
    const { gateway } = await gw.gateway();
    if (gateway.provider !== o.provider)
      throw errors.conflict('The school changed its payment gateway. Start the payment again.');
    if (gateway.confirmBy === 'signature') {
      const valid =
        Boolean(body.providerPaymentId && body.signature) &&
        gateway.verifyCheckout({
          orderId: o.providerOrderId,
          paymentId: body.providerPaymentId!,
          signature: body.signature!,
        });
      if (!valid)
        throw new AppError('VALIDATION_ERROR', 400, "We couldn't verify this payment.", {
          errors: [{ path: 'signature', message: 'Signature does not match' }],
        });
      await settleWithGateway(gateway, o, body.providerPaymentId!, meta);
    } else {
      // No signature from this gateway's checkout: ask it for the order's payment.
      let p: Awaited<ReturnType<PaymentGateway['orderPayment']>>;
      try {
        p = await gateway.orderPayment(o.providerOrderId);
      } catch (e) {
        if (e instanceof GatewayError) throw gatewayDown(e);
        throw e;
      }
      if (p) await settleWithGateway(gateway, o, p.id, meta);
    }
    return result((await onlineRepo.order(ctx.db, o.id))!);
  }

  async function settleWithGateway(
    gateway: PaymentGateway,
    o: OrderRow,
    providerPaymentId: string,
    meta: AuditRequestMeta,
  ) {
    try {
      let p = await gateway.fetchPayment(providerPaymentId, o.providerOrderId);
      if (p.orderId !== o.providerOrderId)
        throw new AppError('VALIDATION_ERROR', 400, "This payment isn't for this order.");
      // Accounts without automatic capture: capture the exact order amount.
      if (p.status === 'authorized' && p.amountPaise === o.totalPaise)
        p = await gateway.capture(p.id, o.providerOrderId, o.totalPaise);
      if (p.status === 'captured')
        await complete(
          o.id,
          { paymentId: p.id, amountPaise: p.amountPaise, method: p.method },
          meta,
        );
      else if (p.status === 'failed') await failed(o.id, p.error, p.id);
      // Anything else: still processing; the webhook will finish it.
    } catch (e) {
      if (e instanceof GatewayError) throw gatewayDown(e);
      throw e;
    }
  }
}
