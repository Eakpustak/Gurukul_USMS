import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export const authRepo = {
  findUserByEmail(db: Db, email: string) {
    return db.user.findUnique({
      where: { email },
      include: { roles: { include: { role: true } } },
    });
  },
  findUserById(db: Db | Tx, id: string) {
    return db.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
  },
  recordFailure(db: Db, id: string, failedLogins: number, lockedUntil: Date | null) {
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
  findPrefs(tx: Tx, id: string) {
    return tx.user.findUnique({ where: { id }, select: { theme: true, locale: true } });
  },
  updatePrefs(tx: Tx, id: string, data: { theme?: 'dark' | 'light' | 'system'; locale?: string }) {
    return tx.user.update({ where: { id }, data });
  },
};
