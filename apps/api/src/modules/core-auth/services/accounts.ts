import { randomInt } from 'node:crypto';
import type { Tx } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { authRepo } from '../repo/auth.repo.js';
import { hashPassword } from './password.js';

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

  /**
   * A parent login: phone only, no password (they sign in with a code sent to the phone).
   * Callers give it the parent role and audit.
   */
  async createPhoneLogin(tx: Tx, input: { name: string; phone: string }) {
    if (await authRepo.phoneTaken(tx, input.phone)) {
      throw errors.conflict(
        'That mobile number already has a login (another parent or staff member). Each login needs its own number.',
      );
    }
    const user = await authRepo.createPhoneUser(tx, input);
    return { userId: user.id };
  },

  /** Switches a login back on with this phone and name (sessions start fresh). */
  async enablePhoneLogin(tx: Tx, userId: string, input: { name: string; phone: string }) {
    if (await authRepo.phoneTaken(tx, input.phone, userId)) {
      throw errors.conflict('That mobile number already has another login.');
    }
    await authRepo.setPhone(tx, userId, input.phone);
    await authRepo.setName(tx, userId, input.name);
    await authRepo.setStatus(tx, userId, 'active');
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

  /** Login status per user id (missing ids are left out). */
  statuses(db: Db | Tx, userIds: string[]) {
    return authRepo.statuses(db, userIds);
  },

  loginInfo(tx: Tx, userId: string) {
    return authRepo.loginInfo(tx, userId);
  },
};
