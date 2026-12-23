import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export interface DuePush {
  id: string;
  attempts: number;
  schoolId: string;
  createdAt: Date;
  notification: { id: string; type: string; readAt: Date | null; user: { locale: string | null } };
  device: { id: string; token: string; familyId: string };
}

export const pushRepo = {
  /** This sign-in's phone; a new token replaces the old one. */
  async saveDevice(db: Db, userId: string, familyId: string, token: string) {
    await db.pushDevice.upsert({
      where: { familyId },
      create: { userId, familyId, token },
      update: { token },
    });
  },
  /** One phone, one sign-in: whoever had this token before, at any school. Outside any school. */
  async freeToken(db: Db, token: string, familyId: string) {
    await db.pushDevice.deleteMany({ where: { token, familyId: { not: familyId } } });
  },
  async removePhonesOf(db: Db, userId: string) {
    await db.pushDevice.deleteMany({ where: { userId } });
  },
  async removeDevices(db: Db, ids: string[]) {
    await db.pushDevice.deleteMany({ where: { id: { in: ids } } });
  },

  /** In the notification's own transaction, so a push exists only if the change does. */
  async queue(db: Db | Tx, stored: Array<{ id: string; userId: string }>) {
    const devices = await db.pushDevice.findMany({
      where: { userId: { in: stored.map((n) => n.userId) } },
      select: { id: true, userId: true },
    });
    if (!devices.length) return;
    const of = new Map(stored.map((n) => [n.userId, n.id]));
    await db.pushMessage.createMany({
      data: devices.map((d) => ({ deviceId: d.id, notificationId: of.get(d.userId)! })),
    });
  },

  /**
   * Takes the next ones for this instance, at any school. They come back by themselves at
   * `until` if the instance stops half-way. Outside any school.
   */
  async claim(db: Db, now: Date, until: Date, take: number): Promise<DuePush[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      UPDATE push_messages SET attempts = attempts + 1, next_at = ${until}
      WHERE id IN (
        SELECT id FROM push_messages WHERE next_at <= ${now}
        ORDER BY next_at LIMIT ${take} FOR UPDATE SKIP LOCKED)
      RETURNING id`;
    if (!rows.length) return [];
    return db.pushMessage.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      select: {
        id: true,
        attempts: true,
        schoolId: true,
        createdAt: true,
        notification: {
          select: { id: true, type: true, readAt: true, user: { select: { locale: true } } },
        },
        device: { select: { id: true, token: true, familyId: true } },
      },
    });
  },
  async done(db: Db, ids: string[]) {
    await db.pushMessage.deleteMany({ where: { id: { in: ids } } });
  },
  async later(db: Db, id: string, at: Date) {
    await db.pushMessage.updateMany({ where: { id }, data: { nextAt: at } });
  },
};
