import { SYSTEM_ROLES } from '@usms/shared';
import { appendFileSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config/index.js';
import { createPrisma, type Db } from '../src/platform/db/index.js';
import type { Manifest, PlatformContext } from '../src/platform/context.js';
import { provisionSchools } from '../src/provision.js';
import { hashPassword } from '../src/modules/core-auth/index.js';

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery';

/** Slug of the school every test runs in unless it creates its own. */
export const TEST_SCHOOL = 'default';

export interface TestApp {
  app: FastifyInstance;
  ctx: PlatformContext;
  /** Platform client: sees every school (no tenant context). Pass `schoolId` on creates. */
  db: Db;
  /** The default test school's id. */
  schoolId: string;
  close: () => Promise<void>;
}

export const TEST_GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';

export async function createTestApp(manifests?: Manifest[]): Promise<TestApp> {
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    CORS_ORIGINS: ORIGIN,
    AUTH_RATE_LIMIT_PER_MIN: '10000',
    API_RATE_LIMIT_PER_MIN: '1000000',
    // Uploads go to a throwaway folder per test run.
    FILES_DIR: join(tmpdir(), `usms-test-files-${process.pid}`),
    // Sign-in codes are kept in memory for tests to read (smsOutbox).
    SMS_DRIVER: 'memory',
    EMAIL_DRIVER: 'memory',
    // Google tokens in tests are signed with a local key (google-signin.test.ts).
    GOOGLE_CLIENT_ID: TEST_GOOGLE_CLIENT_ID,
  });
  const db = createPrisma(config.DATABASE_URL);
  const { app, ctx } = await buildApp({ config, db, manifests });
  await provisionSchools(db, ctx.registry, {
    defaultSchool: TEST_SCHOOL,
    schoolName: 'Test School',
  });
  const schoolId = (await db.school.findUniqueOrThrow({ where: { slug: TEST_SCHOOL } })).id;
  await resetSystemRoleGrants(db);
  if (process.env.AUDIT_COVERAGE) {
    // Exit check: note every successful write and whether it left an audit entry.
    app.addHook('onResponse', async (req, reply) => {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || reply.statusCode >= 300)
        return;
      const audited = await db.auditLog.count({ where: { requestId: req.id } });
      appendFileSync(
        process.env.AUDIT_COVERAGE!,
        `${audited ? 'yes' : 'NO '} ${req.method} ${req.routeOptions.url ?? req.url}\n`,
      );
    });
  }
  await app.ready();
  return {
    app,
    ctx,
    db,
    schoolId,
    close: async () => {
      await app.close();
      await db.$disconnect();
    },
  };
}

let n = 0;
/**
 * Creates a user with the given system role, in the default test school unless `schoolId` is
 * given. Unique email per call so test files don't collide.
 */
export async function createUser(db: Db, roleKey: string, schoolId?: string) {
  const email = `${roleKey}.${Date.now()}.${++n}@test.local`;
  const school =
    schoolId ?? (await db.school.findUniqueOrThrow({ where: { slug: TEST_SCHOOL } })).id;
  const role = await db.role.findFirstOrThrow({ where: { key: roleKey, schoolId: school } });
  const user = await db.user.create({
    data: {
      schoolId: school,
      email,
      name: `Test ${roleKey}`,
      passwordHash: await hashPassword(PASSWORD),
      roles: { create: { roleId: role.id, schoolId: school } },
    },
  });
  return { ...user, email };
}

/** Signs in; `school` (slug) is sent as `X-School`, otherwise DEFAULT_SCHOOL applies. */
export async function login(
  app: FastifyInstance,
  email: string,
  password = PASSWORD,
  school?: string,
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
    headers: school ? { 'x-school': school } : {},
  });
  if (res.statusCode !== 200) throw new Error(`login failed ${res.statusCode}: ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'usms_rt');
  return {
    token: res.json().accessToken as string,
    refresh: cookie?.value ?? '',
    body: res.json(),
  };
}

export async function setModule(t: TestApp, key: string, enabled: boolean) {
  await t.db.moduleState.update({
    where: { schoolId_key: { schoolId: t.schoolId, key } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Lets parents in the default test school sign in with a password (off unless a school allows it). */
export async function allowParentPasswords(t: TestApp) {
  await t.db.authSettings.upsert({
    where: { schoolId: t.schoolId },
    create: { schoolId: t.schoolId, parentMethods: ['phone_otp', 'email_password'] },
    update: { parentMethods: ['phone_otp', 'email_password'] },
  });
}

/** Clears school data in FK-safe order (fees → attendance → students → classes → years). Per-run schema only. */
export async function resetSchoolData(db: Db) {
  // Left by earlier files, these change later ones: notifications counted by type, and a
  // school allowing parent passwords (then parent access hands out a temporary password).
  await db.notification.deleteMany();
  await db.authSettings.deleteMany();
  await db.schoolProfile.updateMany({ data: { logoFileId: null } });
  await db.savedReport.deleteMany();
  await db.privacyRequest.deleteMany();
  await db.privacyConsent.deleteMany();
  await db.privacyNotice.deleteMany();
  await db.serviceBookEntry.deleteMany();
  await db.staffAttendanceMark.deleteMany();
  await db.expense.deleteMany();
  await db.expenseCategory.deleteMany();
  await db.expenseSettings.deleteMany();
  await db.payRunLine.deleteMany();
  await db.payBankAccount.deleteMany();
  await db.payRun.deleteMany();
  await db.paySettings.deleteMany();
  await db.paySalaryLine.deleteMany();
  await db.paySalary.deleteMany();
  await db.payTemplateLine.deleteMany();
  await db.payTemplate.deleteMany();
  await db.payHead.deleteMany();
  await db.inventoryMovement.deleteMany();
  await db.inventoryItem.deleteMany();
  await db.inventoryAsset.deleteMany();
  await db.hostelRollCallMark.deleteMany();
  await db.hostelRollCall.deleteMany();
  await db.hostelOuting.deleteMany();
  await db.hostelStay.deleteMany();
  await db.hostelBed.deleteMany();
  await db.hostelRoom.deleteMany();
  await db.hostelBlock.deleteMany();
  await db.hostelRoomType.deleteMany();
  await db.libraryLoan.deleteMany();
  await db.librarySettings.deleteMany();
  await db.libraryBookCopy.deleteMany();
  await db.libraryBookTitle.deleteMany();
  await db.healthRecord.deleteMany();
  await db.healthVisit.deleteMany();
  await db.healthSuggestion.deleteMany();
  await db.healthProfile.deleteMany();
  await db.visitorVisit.deleteMany();
  await db.visitorGatePass.deleteMany();
  await db.visitorPickupPerson.deleteMany();
  await db.transportRider.deleteMany();
  await db.transportStop.deleteMany();
  await db.transportRoute.deleteMany();
  await db.transportVehicle.deleteMany();
  await db.transportSettings.deleteMany();
  await db.rteScholarship.deleteMany();
  await db.rteScheme.deleteMany();
  await db.rteClaimPayment.deleteMany();
  await db.rteClaimLine.deleteMany();
  await db.rteClaim.deleteMany();
  // Admissions rows point at classes and years (RTE tests make applications too).
  await db.admissionApplication.deleteMany();
  await db.admissionClassPlan.deleteMany();
  await db.admissionOnlineSubmission.deleteMany();
  await db.admissionSettings.deleteMany();
  await db.admissionFormCode.deleteMany();
  await db.rteRate.deleteMany();
  await db.rteStudent.deleteMany();
  await db.rteSettings.deleteMany();
  await db.certificateCopy.deleteMany();
  await db.certificate.deleteMany();
  await db.message.deleteMany();
  await db.smsTemplate.deleteMany();
  await db.ttCover.deleteMany();
  await db.ttAway.deleteMany();
  await db.staffLeave.deleteMany();
  await db.staffLeaveType.deleteMany();
  await db.diaryNote.deleteMany();
  await db.diaryAck.deleteMany();
  await db.diaryLineRevision.deleteMany();
  await db.diaryLine.deleteMany();
  await db.diaryPage.deleteMany();
  await db.libraryResourceTarget.deleteMany();
  await db.libraryResource.deleteMany();
  await db.homeworkHandInFile.deleteMany();
  await db.homeworkHandIn.deleteMany();
  await db.homeworkFile.deleteMany();
  await db.homeworkResource.deleteMany();
  await db.homework.deleteMany();
  await db.ttLesson.deleteMany();
  await db.ttVersion.deleteMany();
  await db.examResultClass.deleteMany();
  await db.examResultRemark.deleteMany();
  await db.examCoschGrade.deleteMany();
  await db.examCoschArea.deleteMany();
  await db.examResult.deleteMany();
  await db.examSheet.deleteMany();
  await db.examPartMark.deleteMany();
  await db.examMark.deleteMany();
  await db.examSettings.deleteMany();
  await db.examGradeScale.deleteMany();
  await db.examPaper.deleteMany();
  await db.exam.deleteMany();
  await db.feeRefund.deleteMany();
  await db.feeAdjustment.deleteMany();
  await db.feeCarryForward.deleteMany();
  await db.feeCreditRefund.deleteMany();
  await db.feeOpeningBalance.deleteMany();
  await db.feeOpeningBatch.deleteMany();
  await db.feeBankMatch.deleteMany();
  await db.feeBankExplained.deleteMany();
  await db.feeBankLine.deleteMany();
  await db.feeBankStatement.deleteMany();
  await db.feeOnlineOrder.deleteMany();
  await db.feeGatewayEvent.deleteMany();
  await db.feeGatewayAccount.deleteMany();
  await db.feeReminder.deleteMany();
  await db.scheduledRun.deleteMany();
  await db.feeFineWaiver.deleteMany();
  await db.feePaymentAllocation.deleteMany();
  await db.feeFine.deleteMany();
  await db.feeCashClose.deleteMany();
  await db.feeCashOut.deleteMany();
  await db.feePaymentAllocation.deleteMany();
  await db.feePayment.deleteMany();
  await db.feeLedgerEntry.deleteMany();
  await db.feeTransportMonth.deleteMany();
  await db.feeDueLine.deleteMany();
  await db.feeDue.deleteMany();
  await db.feeConcessionHead.deleteMany();
  await db.feeConcession.deleteMany();
  await db.feeSettings.deleteMany();
  await db.feeHeadInstallment.deleteMany();
  await db.feeInstallment.deleteMany();
  await db.feeStructureItem.deleteMany();
  await db.feeStructure.deleteMany();
  await db.feeHead.deleteMany();
  await db.leaveRequest.deleteMany();
  await db.attendanceRecord.deleteMany();
  await db.attendanceSession.deleteMany();
  await db.staffAssignment.deleteMany();
  await db.enrollment.deleteMany();
  await db.studentGuardian.deleteMany();
  await db.student.deleteMany();
  await db.guardian.deleteMany();
  await db.schoolClass.deleteMany();
  await db.subject.deleteMany();
  await db.academicYear.deleteMany();
  await db.dataJob.deleteMany();
  await db.numberCounter.deleteMany();
  await db.numberSeries.deleteMany();
}

/**
 * Each test file starts with the system roles' default grants. The test database is shared
 * across files, and some suites edit roles (e.g. empty the Teacher role); without this, the
 * order files run in would decide what later files see.
 */
export async function resetSystemRoleGrants(db: Db) {
  const known = new Set(
    (await db.permission.findMany({ select: { key: true } })).map((p) => p.key),
  );
  for (const seed of SYSTEM_ROLES) {
    if (seed.grants === '*') continue;
    for (const role of await db.role.findMany({ where: { key: seed.key } })) {
      await db.$transaction([
        db.rolePermission.deleteMany({ where: { roleId: role.id } }),
        db.rolePermission.createMany({
          data: seed.grants
            .filter((g) => known.has(g.permission))
            .map((g) => ({
              schoolId: role.schoolId,
              roleId: role.id,
              permissionKey: g.permission,
              scope: g.scope,
            })),
        }),
      ]);
    }
  }
}
