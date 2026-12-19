import { createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import {
  ADMISSIONS_PERMISSIONS as P,
  FORM_APPLICATIONS_PER_PHONE_YEAR,
  FORM_CODES_PER_IP_HOUR,
  FORM_CODES_PER_PHONE_HOUR,
  FORM_CODE_TRIES,
  FORM_CODE_TTL_MIN,
  OTP_LENGTH,
  applicationNo,
  classLabel,
  consentFor,
  onlineFeeFor,
  type OnlineConfirm,
  type PublicApplicationDone,
  type PublicSubmissionStatus,
  type FormSettings,
  type FormSettingsPutSchema,
  type PublicApplicationSchema,
  type PublicForm,
} from '@usms/shared';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { listYearClasses } from '../../academics/index.js';
import { createSenders } from '../../core-auth/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { getAcademicYear, getSchoolContact, listAcademicYears } from '../../core-settings/index.js';
import {
  confirmFormFeeOrder,
  formFeeOnline,
  formFeeOrderStatus,
  startFormFeeOrder,
  type Origins,
} from '../../fees/index.js';
import { admissionsRepo, toDbDate } from '../repo/admissions.repo.js';
import { formRepo } from '../repo/form.repo.js';

type SettingsPut = z.output<typeof FormSettingsPutSchema>;
type PublicApply = z.output<typeof PublicApplicationSchema>;

export const PUBLIC_FORM_PATH = '/apply';
const HOUR = 60 * 60_000;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
/** Same answer for a wrong, used, expired or missing code. */
const badCode = () => invalid('code', 'That code is wrong or has expired. Ask for a new one.');
const closed = () => errors.notFound('Online admission form');

/** The public online form (admissions.md §13 (17)–(23)). */
export function formService(ctx: PlatformContext, log: FastifyBaseLogger) {
  const senders = createSenders(ctx.services, ctx.config, log);
  const key = Buffer.from(
    hkdfSync('sha256', ctx.config.JWT_SECRET, 'usms', 'usms/adm-form-code/v1', 32),
  );
  const hash = (id: string, code: string) =>
    createHmac('sha256', key).update(`${id}:${code}`).digest('hex');

  async function schoolName() {
    const id = tenant.store()?.schoolId;
    const ref = id ? await ctx.schools.byId(id) : null;
    return (await getSchoolContact(ctx.db, ref?.name ?? 'the school')).name;
  }

  /** Years the form may be set to: the current one and later ones. */
  async function openYears() {
    const years = await Promise.all(
      (await listAcademicYears(ctx.db)).map((y) => getAcademicYear(ctx.db, y.id)),
    );
    const current = years.find((y) => y?.isCurrent);
    return years.filter(
      (y): y is NonNullable<typeof y> =>
        !!y && (y.isCurrent || (!!current && y.startDate > current.startDate)),
    );
  }

  /** The form as parents see it, or 404 when the school has no open form. */
  async function openForm() {
    if (!tenant.store()?.schoolId || !ctx.registry.isEnabled('admissions')) throw closed();
    if (ctx.billing.isReadOnly('admissions')) throw closed();
    const s = await formRepo.settings(ctx.db);
    if (!s?.formEnabled || !s.formYearId) throw closed();
    const year = (await openYears()).find((y) => y.id === s.formYearId);
    if (!year) throw closed();
    const classes = await listYearClasses(ctx.db, year.id);
    if (!classes.length) throw closed();
    const school = await schoolName();
    return { s, year, classes, school, consent: consentFor(s.consentText, school) };
  }

  return {
    async settings(who: Principal): Promise<FormSettings> {
      const s = await formRepo.settings(ctx.db);
      return {
        enabled: s?.formEnabled ?? false,
        yearId: s?.formYearId ?? null,
        intro: s?.intro ?? null,
        consentText: s?.consentText ?? null,
        consentShown: consentFor(s?.consentText, await schoolName()),
        path: PUBLIC_FORM_PATH,
        canManage: !!scopeFor(who, P.form),
      };
    },

    async setSettings(who: Principal, body: SettingsPut, meta: AuditRequestMeta) {
      if (body.yearId && !(await openYears()).some((y) => y.id === body.yearId))
        throw invalid('yearId', 'Choose this year or a later one');
      await ctx.db.$transaction(async (tx) => {
        const before = await formRepo.settings(tx);
        await formRepo.saveSettings(tx, {
          formEnabled: body.enabled,
          formYearId: body.yearId,
          intro: body.intro ?? null,
          consentText: body.consentText ?? null,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'admissions.form.update',
          entity: 'admission_settings',
          entityId: tenant.requireSchoolId(),
          before: before
            ? {
                enabled: before.formEnabled,
                yearId: before.formYearId,
                ownConsent: !!before.consentText,
              }
            : null,
          after: { enabled: body.enabled, yearId: body.yearId, ownConsent: !!body.consentText },
        });
      });
      return this.settings(who);
    },

    async publicForm(): Promise<PublicForm> {
      const f = await openForm();
      const plans = await admissionsRepo.plans(ctx.db, f.year.id);
      const online = await onlineFees();
      return {
        school: f.school,
        year: f.year.label,
        intro: f.s.intro,
        consent: f.consent,
        classes: f.classes.map((c) => {
          const fee = plans.get(c.id)?.formFeePaise ?? null;
          return {
            id: c.id,
            label: c.label,
            formFeePaise: fee,
            payOnline: !!fee && !!online,
            onlineFeePaise: fee && online ? onlineFeeFor(online.feeRule, fee) : 0,
          };
        }),
        codeLength: OTP_LENGTH,
      };
    },

    /**
     * Sends a code to the mobile. Over the limits the answer is a 429; a failed SMS is a 503
     * (unlike sign-in, a code here doesn't reveal whether anyone is registered).
     */
    async sendCode(phone: string, ip: string | null) {
      const f = await openForm();
      if (!senders.sms.enabled)
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          'The school can’t send SMS codes right now. Please contact the school office.',
        );
      const since = new Date(Date.now() - HOUR);
      const [byPhone, byIp] = await Promise.all([
        formRepo.codesSince(ctx.db, { phone }, since),
        ip ? formRepo.codesSince(ctx.db, { ip }, since) : 0,
      ]);
      if (byPhone >= FORM_CODES_PER_PHONE_HOUR || byIp >= FORM_CODES_PER_IP_HOUR)
        throw new AppError(
          'RATE_LIMITED',
          429,
          'Too many codes asked for. Please try again in an hour.',
        );
      const id = uuidv7();
      const code = String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
      await formRepo.openCode(ctx.db, {
        id,
        phone,
        codeHash: hash(id, code),
        expiresAt: new Date(Date.now() + FORM_CODE_TTL_MIN * 60_000),
        ip,
      });
      await senders.sms
        .send(
          phone,
          `${code} is your code to apply for admission at ${f.school}. It expires in ${FORM_CODE_TTL_MIN} minutes. Never share it.`,
        )
        .catch((err: Error) => {
          log.error({ err: err.message }, 'admission form code not sent');
          throw new AppError(
            'SERVICE_UNAVAILABLE',
            503,
            'The code couldn’t be sent. Please try again in a few minutes.',
          );
        });
      return { ok: true as const, expiresIn: FORM_CODE_TTL_MIN * 60 };
    },

    /**
     * Checks the code and records the application (Applied, Online form) with the consent. A
     * class with a form fee the school takes online waits for the payment instead (§13 (30)):
     * the form is kept and the gateway checkout opened; it becomes the application once paid.
     */
    async apply(body: PublicApply, meta: AuditRequestMeta, origins: Origins) {
      const f = await openForm();
      const cls = f.classes.find((c) => c.id === body.classId);
      if (!cls) throw invalid('classId', 'Choose a class');
      const fee = (await admissionsRepo.plans(ctx.db, f.year.id)).get(cls.id)?.formFeePaise ?? null;
      const online = fee ? await onlineFees() : null;
      const code = await formRepo.liveCode(ctx.db, body.phone);
      if (!code) throw badCode();
      const ok = timingSafeEqual(
        Buffer.from(code.codeHash, 'hex'),
        Buffer.from(hash(code.id, body.code), 'hex'),
      );
      if (!ok) {
        await formRepo.failCode(ctx.db, code.id, code.attempts + 1 >= FORM_CODE_TRIES);
        throw badCode();
      }
      const consentedAt = new Date();
      const done = await ctx.db.$transaction(async (tx) => {
        if (!(await formRepo.useCode(tx, code.id))) throw badCode();
        // One parent, a few children: up to the yearly limit, never the same child twice.
        await formRepo.lockPhone(tx, f.year.id, body.phone);
        const mine = await formRepo.onlineByPhone(tx, f.year.id, body.phone);
        const same = (x: string | null | undefined) => (x ?? '').trim().toLowerCase();
        if (
          mine.some(
            (m) =>
              m.classId === body.classId &&
              same(m.firstName) === same(body.firstName) &&
              same(m.lastName) === same(body.lastName),
          )
        )
          throw errors.conflict(
            `You have already applied for ${body.firstName} in ${cls.label}. The school will contact you.`,
          );
        if (mine.length >= FORM_APPLICATIONS_PER_PHONE_YEAR)
          throw errors.conflict(
            `Up to ${FORM_APPLICATIONS_PER_PHONE_YEAR} applications from one mobile. Please contact the school office.`,
          );
        const details = detailsOf(body);
        if (fee && online) {
          const id = uuidv7();
          await formRepo.createSubmission(tx, {
            id,
            yearId: f.year.id,
            classId: cls.id,
            phone: body.phone,
            details,
            consentText: f.consent,
            consentedAt,
          });
          await ctx.audit.record(tx, meta, {
            action: 'admissions.submission.create',
            entity: 'admission_submission',
            entityId: id,
            after: { yearId: f.year.id, classId: cls.id, formFeePaise: fee },
          });
          return { kind: 'pay' as const, id };
        }
        const a = await createOnline(tx, {
          yearId: f.year.id,
          yearLabel: f.year.label,
          classId: cls.id,
          phone: body.phone,
          details,
          consentText: f.consent,
          consentedAt,
          meta,
        });
        return { kind: 'sent' as const, a };
      });
      if (done.kind === 'sent') {
        const sent: PublicApplicationDone = { status: 'sent', ...done.a, formFeeDuePaise: fee };
        return sent;
      }
      return pay(done.id, origins);
    },

    /** Opens the checkout again for a form still waiting for its fee. */
    async payAgain(id: string, origins: Origins): Promise<PublicApplicationDone> {
      const s = await formRepo.submission(ctx.db, id);
      if (!s || s.status !== 'pending') throw errors.notFound('Application');
      return pay(id, origins);
    },

    /** The checkout ended: verify with the gateway; the application follows once paid. */
    async confirm(id: string, body: OnlineConfirm, meta: AuditRequestMeta) {
      const s = await formRepo.submission(ctx.db, id);
      if (!s) throw errors.notFound('Application');
      if (s.status === 'pending' && ctx.registry.isEnabled('fees'))
        await confirmFormFeeOrder(ctx, id, body, meta);
      return status(id);
    },

    status,

    /** The form fee was paid (event or a status check): make the application, once. */
    finalize,
  };

  async function onlineFees() {
    return ctx.registry.isEnabled('fees') ? formFeeOnline(ctx) : null;
  }

  /** The gateway checkout for a waiting form (one order per form). */
  async function pay(id: string, origins: Origins): Promise<PublicApplicationDone> {
    if (!ctx.registry.isEnabled('fees'))
      throw errors.conflict('The school can’t take payments now.');
    const s = (await formRepo.submission(ctx.db, id))!;
    const fee = (await admissionsRepo.plans(ctx.db, s.yearId)).get(s.classId)?.formFeePaise;
    if (!fee) throw errors.conflict('This class has no form fee now. Please apply again.');
    const year = await getAcademicYear(ctx.db, s.yearId);
    const label = classLabel(s.schoolClass.name, s.schoolClass.stream);
    const d = s.details as unknown as Details;
    const checkout = await startFormFeeOrder(
      ctx,
      {
        applicationId: id,
        yearId: s.yearId,
        amountPaise: fee,
        forText: `Admission form fee (online) · ${label}, ${year?.label ?? ''}`,
        receivedFrom: d.guardianName,
        phone: s.phone!,
      },
      origins,
      `${PUBLIC_FORM_PATH}?paid=${id}`,
    );
    return { status: 'pay', submissionId: id, classLabel: label, checkout };
  }

  async function status(id: string): Promise<PublicSubmissionStatus> {
    const s = await formRepo.submission(ctx.db, id);
    if (!s) throw errors.notFound('Application');
    const label = classLabel(s.schoolClass.name, s.schoolClass.stream);
    const order = ctx.registry.isEnabled('fees') ? await formFeeOrderStatus(ctx, id) : null;
    // Paid but the event hasn't been handled yet: make it now (idempotent).
    if (s.status === 'pending' && order?.status === 'paid') await finalize(id);
    const a = await admissionsRepo.find(ctx.db, id);
    if (a)
      return {
        status: 'sent',
        number: applicationNo(a.seq),
        classLabel: label,
        receiptNo: order?.receipt?.receiptNo ?? null,
        failureReason: null,
      };
    const failed = order?.status === 'failed' || order?.status === 'mismatch';
    return {
      status: failed ? 'failed' : 'pending',
      number: null,
      classLabel: label,
      receiptNo: null,
      failureReason: failed ? (order?.failureReason ?? null) : null,
    };
  }

  async function finalize(id: string) {
    const meta: AuditRequestMeta = {
      actorId: null,
      actorRole: 'system',
      ip: null,
      ua: null,
      requestId: null,
    };
    const first = await formRepo.submission(ctx.db, id);
    if (!first || first.status !== 'pending') return;
    const year = await getAcademicYear(ctx.db, first.yearId);
    await ctx.db.$transaction(async (tx) => {
      const s = await formRepo.lockSubmission(tx, id);
      if (!s || s.status !== 'pending') return;
      await createOnline(tx, {
        id,
        yearId: s.yearId,
        yearLabel: year?.label ?? '',
        classId: s.classId,
        phone: s.phone!,
        details: s.details as unknown as Details,
        consentText: s.consentText,
        consentedAt: s.consentedAt,
        meta,
      });
      await formRepo.markSent(tx, id);
    });
  }

  /** The application from an online form: Applied, Online form, the office told (no names). */
  async function createOnline(
    tx: Tx,
    x: {
      id?: string;
      yearId: string;
      yearLabel: string;
      classId: string;
      phone: string;
      details: Details;
      consentText: string;
      consentedAt: Date;
      meta: AuditRequestMeta;
    },
  ) {
    const d = x.details;
    const seq = await admissionsRepo.nextSeq(tx, x.yearId);
    const a = await admissionsRepo.create(tx, {
      ...(x.id ? { id: x.id } : {}),
      yearId: x.yearId,
      classId: x.classId,
      seq,
      stage: 'applied',
      source: 'online',
      firstName: d.firstName,
      lastName: d.lastName,
      dob: toDbDate(d.dob),
      gender: d.gender,
      previousSchool: d.previousSchool,
      guardianName: d.guardianName,
      guardianRelation: d.guardianRelation,
      guardianPhone: x.phone,
      guardianEmail: d.guardianEmail,
      note: d.note,
      consentText: x.consentText,
      consentedAt: x.consentedAt,
    });
    const label = classLabel(a.schoolClass.name, a.schoolClass.stream);
    const office = (await usersHolding(tx, P.write)).map((u) => u.id);
    const told = await notify(tx, {
      userIds: office,
      type: 'admissions.application.online',
      title: `Online application ${applicationNo(seq)}`,
      body: `${label}, ${x.yearLabel}`,
      link: '/admissions',
      data: { applicationId: a.id },
      dedupeKey: `admissions.online:${a.id}`,
    });
    await ctx.audit.record(tx, x.meta, {
      action: 'admissions.application.create',
      entity: 'admission_application',
      entityId: a.id,
      after: {
        number: applicationNo(seq),
        yearId: a.yearId,
        classId: a.classId,
        stage: a.stage,
        source: a.source,
        consent: true,
        notified: told,
      },
    });
    return { number: applicationNo(seq), classLabel: label };
  }
}

/** The parent's details kept with a form waiting for its fee. */
interface Details {
  firstName: string;
  lastName: string | null;
  dob: string;
  gender: string;
  previousSchool: string | null;
  guardianName: string;
  guardianRelation: string;
  guardianEmail: string | null;
  note: string | null;
}
const detailsOf = (b: PublicApply): Details => ({
  firstName: b.firstName,
  lastName: b.lastName ?? null,
  dob: b.dob,
  gender: b.gender,
  previousSchool: b.previousSchool ?? null,
  guardianName: b.guardianName,
  guardianRelation: b.guardianRelation,
  guardianEmail: b.guardianEmail ?? null,
  note: b.note ?? null,
});
