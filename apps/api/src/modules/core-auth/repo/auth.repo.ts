import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export const authRepo = {
  findUserByEmail(db: Db | Tx, email: string) {
    return db.user.findFirst({
      where: { email },
      include: { roles: { include: { role: true } } },
    });
  },
  findUserById(db: Db | Tx, id: string) {
    return db.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
  },
  recordFailure(db: Db | Tx, id: string, failedLogins: number, lockedUntil: Date | null) {
    return db.user.update({ where: { id }, data: { failedLogins, lockedUntil } });
  },
  recordSuccess(tx: Tx, id: string) {
    return tx.user.update({
      where: { id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
  },
  createSession(
    tx: Tx,
    data: {
      userId: string;
      familyId: string;
      refreshHash: string;
      ip?: string;
      userAgent?: string;
      client: string;
      expiresAt: Date;
    },
  ) {
    return tx.session.create({ data });
  },
  findSessionByHash(db: Db | Tx, refreshHash: string) {
    return db.session.findUnique({ where: { refreshHash } });
  },
  markRotated(tx: Tx, id: string) {
    return tx.session.updateMany({
      where: { id, rotatedAt: null, revokedAt: null },
      data: { rotatedAt: new Date() },
    });
  },
  revokeFamily(db: Db | Tx, familyId: string) {
    return db.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
  findDevice(tx: Tx, userId: string, tokenHash: string) {
    return tx.authDevice.findUnique({ where: { userId_tokenHash: { userId, tokenHash } } });
  },
  countDevices(tx: Tx, userId: string) {
    return tx.authDevice.count({ where: { userId } });
  },
  /** Remembers the browser and forgets ones not used since `before`. */
  async saveDevice(tx: Tx, userId: string, tokenHash: string, before: Date) {
    await tx.authDevice.upsert({
      where: { userId_tokenHash: { userId, tokenHash } },
      create: { userId, tokenHash },
      update: { lastUsedAt: new Date() },
    });
    await tx.authDevice.deleteMany({ where: { userId, lastUsedAt: { lt: before } } });
  },
  findPrefs(tx: Tx, id: string) {
    return tx.user.findUnique({ where: { id }, select: { theme: true, locale: true } });
  },
  updatePrefs(tx: Tx, id: string, data: { theme?: 'dark' | 'light' | 'system'; locale?: string }) {
    return tx.user.update({ where: { id }, data });
  },

  /* ------------------------------------------------------- parent phone OTP */

  findUserByPhone(db: Db | Tx, phone: string) {
    return db.user.findFirst({
      where: { phone },
      include: { roles: { include: { role: true } } },
    });
  },
  countChallengesSince(db: Db | Tx, userId: string, since: Date) {
    return db.otpChallenge.count({ where: { userId, createdAt: { gte: since } } });
  },
  /** A new code replaces any earlier one still open. */
  async openChallenge(
    tx: Tx,
    data: {
      id: string;
      userId: string;
      channel: string;
      codeHash: string;
      expiresAt: Date;
      ip: string | null;
    },
  ) {
    await tx.otpChallenge.updateMany({
      where: { userId: data.userId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return tx.otpChallenge.create({ data });
  },
  liveChallenge(db: Db | Tx, userId: string, channel: string) {
    return db.otpChallenge.findFirst({
      where: { userId, channel, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
  },
  /** A wrong code: one try used; the last try closes the challenge. */
  failChallenge(db: Db | Tx, id: string, attempts: number, close: boolean) {
    return db.otpChallenge.update({
      where: { id },
      data: { attempts, ...(close ? { consumedAt: new Date() } : {}) },
    });
  },
  /** Single use: only one caller can close it. */
  consumeChallenge(tx: Tx, id: string) {
    return tx.otpChallenge.updateMany({
      where: { id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
  },

  getSettings(db: Db | Tx) {
    return db.authSettings.findFirst();
  },
  async saveSettings(
    tx: Tx,
    data: { parentMethods: string[]; googleEnabled: boolean },
    updatedBy: string | null,
  ) {
    const row = await tx.authSettings.findFirst({ select: { id: true } });
    return row
      ? tx.authSettings.update({ where: { id: row.id }, data: { ...data, updatedBy } })
      : tx.authSettings.create({ data: { ...data, updatedBy } });
  },
  /** Google sign-in retired an unused temporary password: it stops working. */
  dropTemporaryPassword(tx: Tx, id: string) {
    return tx.user.update({
      where: { id },
      data: { passwordHash: null, mustChangePassword: false },
    });
  },

  /* ------------------------------------------------ two-step sign-in (ADR-027) */

  setTwoStepDue(tx: Tx, id: string, twoStepDueAt: Date) {
    return tx.user.updateMany({ where: { id, twoStepDueAt: null }, data: { twoStepDueAt } });
  },
  setTotp(
    tx: Tx,
    id: string,
    data: { totpSecret?: string; totpEnabled: boolean; totpLastStep: number | null },
  ) {
    return tx.user.update({ where: { id }, data });
  },
  async clearTotp(tx: Tx, id: string, twoStepDueAt: Date | null) {
    await tx.recoveryCode.deleteMany({ where: { userId: id } });
    return tx.user.update({
      where: { id },
      data: {
        totpSecret: null,
        totpEnabled: false,
        totpLastStep: null,
        ...(twoStepDueAt ? { twoStepDueAt } : {}),
      },
    });
  },
  /** Single use: only one caller can use a step, and never an earlier one. */
  async useTotpStep(tx: Tx, id: string, step: number) {
    const r = await tx.user.updateMany({
      where: {
        id,
        totpEnabled: true,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
      },
      data: { totpLastStep: step },
    });
    return r.count === 1;
  },
  async useRecoveryCode(tx: Tx, userId: string, codeHash: string) {
    const r = await tx.recoveryCode.updateMany({
      where: { userId, codeHash, usedAt: null },
      data: { usedAt: new Date() },
    });
    return r.count === 1;
  },
  async replaceRecoveryCodes(tx: Tx, userId: string, hashes: string[]) {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId, codeHash })) });
  },
  recoveryCodesLeft(db: Db | Tx, userId: string) {
    return db.recoveryCode.count({ where: { userId, usedAt: null } });
  },

  /* ----------------------------------------------- accounts (other modules) */

  async phoneTaken(db: Db | Tx, phone: string, exceptUserId?: string) {
    return Boolean(
      await db.user.findFirst({
        where: { phone, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
        select: { id: true },
      }),
    );
  },
  async emailTakenBy(db: Db | Tx, email: string, exceptUserId?: string) {
    return Boolean(
      await db.user.findFirst({
        where: { email, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
        select: { id: true },
      }),
    );
  },
  createPortalUser(
    tx: Tx,
    data: {
      name: string;
      phone: string | null;
      email: string | null;
      passwordHash: string | null;
      mustChangePassword: boolean;
    },
  ) {
    return tx.user.create({ data, select: { id: true } });
  },
  setEmail(tx: Tx, id: string, email: string | null) {
    return tx.user.update({ where: { id }, data: { email } });
  },
  setPhone(tx: Tx, id: string, phone: string) {
    return tx.user.update({ where: { id }, data: { phone } });
  },

  async emailTaken(db: Db | Tx, email: string) {
    return Boolean(await db.user.findFirst({ where: { email }, select: { id: true } }));
  },
  createUser(
    tx: Tx,
    data: { name: string; email: string; passwordHash: string; mustChangePassword: boolean },
  ) {
    return tx.user.create({ data, select: { id: true } });
  },
  setPassword(db: Db | Tx, id: string, passwordHash: string, mustChangePassword: boolean) {
    return db.user.update({
      where: { id },
      data: {
        passwordHash,
        mustChangePassword,
        status: 'active',
        failedLogins: 0,
        lockedUntil: null,
      },
    });
  },
  setStatus(tx: Tx, id: string, status: 'active' | 'disabled') {
    return tx.user.update({ where: { id }, data: { status } });
  },
  eraseUser(tx: Tx, id: string) {
    return tx.user.update({
      where: { id },
      data: {
        name: 'Erased',
        email: null,
        phone: null,
        passwordHash: null,
        status: 'disabled',
        totpEnabled: false,
        totpSecret: null,
      },
    });
  },
  setName(tx: Tx, id: string, name: string) {
    return tx.user.update({ where: { id }, data: { name } });
  },
  findPasswordHash(db: Db | Tx, id: string) {
    return db.user.findUnique({ where: { id }, select: { passwordHash: true } });
  },
  /** Ends every session of a user, optionally keeping one login (family). */
  revokeUserSessions(db: Db | Tx, userId: string, keepFamilyId?: string) {
    return db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepFamilyId ? { familyId: { not: keepFamilyId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  },
  /** When the person last proved who they are for this session (refreshing doesn't count). */
  async signedInAt(db: Db | Tx, sessionId: string): Promise<Date | null> {
    const s = await db.session.findUnique({
      where: { id: sessionId },
      select: { familyId: true },
    });
    if (!s) return null;
    const first = await db.session.aggregate({
      where: { familyId: s.familyId },
      _min: { createdAt: true },
    });
    return first._min.createdAt;
  },
  /** A deleted account: where and on what it signed in, its codes and its choices. */
  async eraseTraces(tx: Tx, userId: string) {
    await tx.session.deleteMany({ where: { userId } });
    await tx.authDevice.deleteMany({ where: { userId } });
    await tx.otpChallenge.deleteMany({ where: { userId } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { lastLoginAt: null } });
  },
  /** Which sign-in a session belongs to, and from what (website or app). */
  signInOf(db: Db | Tx, sessionId: string) {
    return db.session.findUnique({
      where: { id: sessionId },
      select: { familyId: true, client: true },
    });
  },
  /** Those of these sign-ins that still work. */
  async liveFamilies(db: Db | Tx, familyIds: string[]) {
    const rows = await db.session.findMany({
      where: {
        familyId: { in: familyIds },
        revokedAt: null,
        rotatedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'active' },
      },
      select: { familyId: true },
    });
    return new Set(rows.map((r) => r.familyId));
  },
  findSessionFamily(db: Db | Tx, sessionId: string) {
    return db.session.findUnique({ where: { id: sessionId }, select: { familyId: true } });
  },
  async statuses(db: Db | Tx, ids: string[]) {
    if (!ids.length) return new Map<string, 'active' | 'disabled'>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true },
    });
    return new Map(rows.map((r) => [r.id, r.status as 'active' | 'disabled']));
  },
  loginInfo(db: Db | Tx, id: string) {
    return db.user.findUnique({
      where: { id },
      select: {
        email: true,
        status: true,
        lastLoginAt: true,
        mustChangePassword: true,
        totpEnabled: true,
        roles: { select: { role: { select: { key: true, name: true } } } },
      },
    });
  },
};
