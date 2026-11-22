import { randomInt } from 'node:crypto';
import type { Tx } from '../../../platform/context.js';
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

  loginInfo(tx: Tx, userId: string) {
    return authRepo.loginInfo(tx, userId);
  },
};
