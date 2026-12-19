import { randomInt } from 'node:crypto';
import type { Tx } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { authRepo } from '../repo/auth.repo.js';
import { hashPassword } from './password.js';
import { PARENT_LOGIN_METHODS, type ParentLoginMethod } from '@usms/shared';

/** A parent's phone and email must not belong to any other login in the school. */
async function assertFree(tx: Tx, phone: string, email: string | null, exceptUserId?: string) {
  if (await authRepo.phoneTaken(tx, phone, exceptUserId)) {
    throw errors.conflict(
      'That mobile number already has a login (another parent or staff member). Each login needs its own number.',
    );
  }
  if (email && (await authRepo.emailTakenBy(tx, email, exceptUserId))) {
    throw errors.conflict('That email already has a login. Each login needs its own email.');
  }
}

/** No 0/O, 1/l/I: easy to read out over the phone. 14 chars ≈ 60 bits. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function temporaryPassword(): string {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${pick()}-${pick()}-${pick()}`;
}

/**
 * Logins created by other modules (staff "app access"). The password is shown once to the admin
 * and must be changed at first sign-in. Callers run these inside their own transaction and audit.
 */
export const accounts = {
  async createLogin(tx: Tx, input: { name: string; email: string }) {
    const email = input.email.toLowerCase();
    if (await authRepo.emailTaken(tx, email)) {
      throw errors.conflict('That email already has a login. Use a different email.');
    }
    const password = temporaryPassword();
    const user = await authRepo.createUser(tx, {
      name: input.name,
      email,
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
    });
    return { userId: user.id, temporaryPassword: password };
  },

  /** New temporary password; re-enables, unlocks and signs the user out everywhere. */
  async resetLogin(tx: Tx, userId: string) {
    const password = temporaryPassword();
    await authRepo.setPassword(tx, userId, await hashPassword(password), true);
    await authRepo.revokeUserSessions(tx, userId);
    return { temporaryPassword: password };
  },

  /** Blocks sign-in and ends every session right away. */
  async disableLogin(tx: Tx, userId: string) {
    await authRepo.setStatus(tx, userId, 'disabled');
    await authRepo.revokeUserSessions(tx, userId);
  },

  async renameLogin(tx: Tx, userId: string, name: string) {
    await authRepo.setName(tx, userId, name);
  },

  /** How parents may sign in at this school (defaults when never set). */
  async parentLoginMethods(db: Db | Tx): Promise<ParentLoginMethod[]> {
    const saved = ((await authRepo.getSettings(db))?.parentMethods ?? [
      'phone_otp',
    ]) as ParentLoginMethod[];
    return PARENT_LOGIN_METHODS.filter((m) => saved.includes(m));
  },

  /**
   * A parent login with their mobile and/or email. `withPassword` adds a one-time temporary
   * password (must be changed at first sign-in) for schools that allow email + password.
   * Callers give it the parent role and audit.
   */
  async createParentLogin(
    tx: Tx,
    input: { name: string; phone: string; email: string | null; withPassword: boolean },
  ) {
    await assertFree(tx, input.phone, input.email);
    const password = input.withPassword ? temporaryPassword() : null;
    const user = await authRepo.createPortalUser(tx, {
      name: input.name,
      phone: input.phone,
      email: input.email,
      passwordHash: password ? await hashPassword(password) : null,
      mustChangePassword: Boolean(password),
    });
    return { userId: user.id, temporaryPassword: password };
  },

  /** Switches a parent login back on with the record's details (sessions start fresh). */
  async enableParentLogin(
    tx: Tx,
    userId: string,
    input: { name: string; phone: string; email: string | null; withPassword: boolean },
  ) {
    await assertFree(tx, input.phone, input.email, userId);
    await authRepo.setPhone(tx, userId, input.phone);
    await authRepo.setEmail(tx, userId, input.email);
    await authRepo.setName(tx, userId, input.name);
    await authRepo.setStatus(tx, userId, 'active');
    await authRepo.revokeUserSessions(tx, userId);
    if (!input.withPassword) return { temporaryPassword: null };
    return accounts.resetLogin(tx, userId);
  },

  /** The sign-in email changed (or was removed): old sessions end. */
  async changeLoginEmail(tx: Tx, userId: string, email: string | null) {
    if (email && (await authRepo.emailTakenBy(tx, email, userId))) {
      throw errors.conflict('That email already has another login.');
    }
    await authRepo.setEmail(tx, userId, email);
    await authRepo.revokeUserSessions(tx, userId);
  },

  /** The sign-in phone changed: old sessions end so the old number can't stay signed in. */
  async changeLoginPhone(tx: Tx, userId: string, phone: string) {
    if (await authRepo.phoneTaken(tx, phone, userId)) {
      throw errors.conflict('That mobile number already has another login.');
    }
    await authRepo.setPhone(tx, userId, phone);
    await authRepo.revokeUserSessions(tx, userId);
  },

  /**
   * A parent's data is being erased: name, mobile, email and password go and the login closes.
   * Someone with any other role at the school (a teacher who is a parent) keeps their login.
   */
  async eraseParentLogin(tx: Tx, userId: string) {
    const info = await authRepo.loginInfo(tx, userId);
    if (!info || info.roles.some((r) => r.role.key !== 'parent')) return false;
    await authRepo.eraseUser(tx, userId);
    await authRepo.revokeUserSessions(tx, userId);
    return true;
  },

  /** Login status per user id (missing ids are left out). */
  statuses(db: Db | Tx, userIds: string[]) {
    return authRepo.statuses(db, userIds);
  },

  loginInfo(tx: Tx, userId: string) {
    return authRepo.loginInfo(tx, userId);
  },
};
