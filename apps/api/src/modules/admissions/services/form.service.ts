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
  type FormSettings,
  type FormSettingsPutSchema,
  type PublicApplicationSchema,
  type PublicForm,
} from '@usms/shared';
import { scopeFor } from '../../../platform/auth/scopes.js';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { listYearClasses } from '../../academics/index.js';
import { createSenders } from '../../core-auth/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { getAcademicYear, getSchoolContact, listAcademicYears } from '../../core-settings/index.js';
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
      return {
        school: f.school,
        year: f.year.label,
        intro: f.s.intro,
        consent: f.consent,
        classes: f.classes.map((c) => ({ id: c.id, label: c.label })),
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

    /** Checks the code and records the application (Applied, Online form) with the consent. */
    async apply(body: PublicApply, meta: AuditRequestMeta) {
      const f = await openForm();
      const cls = f.classes.find((c) => c.id === body.classId);
      if (!cls) throw invalid('classId', 'Choose a class');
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
      const row = await ctx.db.$transaction(async (tx) => {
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
        const seq = await admissionsRepo.nextSeq(tx, f.year.id);
        const a = await admissionsRepo.create(tx, {
          yearId: f.year.id,
          classId: body.classId,
          seq,
          stage: 'applied',
          source: 'online',
          firstName: body.firstName,
          lastName: body.lastName ?? null,
          dob: toDbDate(body.dob),
          gender: body.gender,
          previousSchool: body.previousSchool ?? null,
          guardianName: body.guardianName,
          guardianRelation: body.guardianRelation,
          guardianPhone: body.phone,
          guardianEmail: body.guardianEmail ?? null,
          note: body.note ?? null,
          consentText: f.consent,
          consentedAt: new Date(),
        });
        const label = classLabel(a.schoolClass.name, a.schoolClass.stream);
        const office = (await usersHolding(tx, P.write)).map((u) => u.id);
        const told = await notify(tx, {
          userIds: office,
          type: 'admissions.application.online',
          title: `Online application ${applicationNo(seq)}`,
          body: `${label}, ${f.year.label}`,
          link: '/admissions',
          data: { applicationId: a.id },
          dedupeKey: `admissions.online:${a.id}`,
        });
        await ctx.audit.record(tx, meta, {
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
      });
      return row;
    },
  };
}
