import type { FastifyBaseLogger } from 'fastify';
import type { PlatformContext } from '../../../platform/context.js';
import type { ServiceConfig } from '../../../platform/services.js';
import { errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { liveSignIns, signInOf } from '../../core-auth/index.js';
import { notificationsRepo } from '../repo/notifications.repo.js';
import { pushRepo, type DuePush } from '../repo/push.repo.js';
import { sendPush, type FirebaseAccount } from './fcm.js';
import { pushLine } from './push-text.js';

const BATCH = 100;
/** Sent side by side: Firebase is quick, the server is small. */
const AT_ONCE = 10;
/** An instance that stops half-way gives its batch back after this. */
const LEASE_MS = 5 * 60_000;
const MAX_ATTEMPTS = 6;
/** Yesterday's news isn't pushed; it's still in the app's inbox. */
const MAX_AGE_MS = 24 * 3600_000;
const waitMs = (attempts: number) => 30_000 * 4 ** (attempts - 1);

export function firebaseAccount(cfg: ServiceConfig | null): FirebaseAccount | null {
  const { projectId, clientEmail } = cfg?.settings ?? {};
  if (!cfg?.secret || typeof projectId !== 'string' || typeof clientEmail !== 'string') return null;
  return { projectId, clientEmail, privateKey: cfg.secret, version: cfg.version };
}

/** The signed-in app's phone. Only the app's own sign-ins have one. */
export async function registerPhone(
  ctx: PlatformContext,
  who: { userId: string; sessionId: string },
  token: string,
) {
  const signIn = await signInOf(ctx.db, who.sessionId);
  if (signIn?.client !== 'android') throw errors.conflict('Only the phone app can do this.');
  await tenant.platform(() => pushRepo.freeToken(ctx.db, token, signIn.familyId));
  await pushRepo.saveDevice(ctx.db, who.userId, signIn.familyId, token);
  return { ok: true as const };
}

/** The login is gone: so are its phones and its inbox, which names children. */
export const forgetAccount = (ctx: PlatformContext) => async (payload: unknown) => {
  const { userId } = payload as { userId: string };
  await pushRepo.removePhonesOf(ctx.db, userId);
  await notificationsRepo.eraseInbox(ctx.db, userId);
};

export interface PushQueue {
  /** Sends what is due, until nothing is left. Returns how many went out. */
  drain: (now?: Date) => Promise<number>;
  /** Starts sending in the background; a call while it runs makes it look once more. */
  kick: (log: FastifyBaseLogger) => void;
}

/** Sends queued pushes. Every API instance may run it; each push goes to one of them. */
export function createPushQueue(ctx: PlatformContext): PushQueue {
  async function one(p: DuePush, account: FirebaseAccount, live: boolean, now: Date) {
    const school = await ctx.schools.byId(p.schoolId);
    if (!live) {
      // Signed out, signed out everywhere, disabled or expired: this phone is nobody's now.
      await pushRepo.removeDevices(ctx.db, [p.device.id]);
      return false;
    }
    const tooOld = now.getTime() - p.createdAt.getTime() > MAX_AGE_MS;
    if (p.notification.readAt || tooOld || school?.status !== 'active') {
      await pushRepo.done(ctx.db, [p.id]);
      return false;
    }
    const result = await sendPush(account, p.device.token, {
      title: school.name,
      // In the parent's language when the school has it on (docs/I18N.md); else English.
      body: pushLine(
        p.notification.type,
        school.parentLanguages.includes(p.notification.user.locale ?? '')
          ? p.notification.user.locale
          : null,
      ),
      id: p.notification.id,
      school: school.slug,
    }).catch(() => 'later' as const);
    if (result === 'gone') await pushRepo.removeDevices(ctx.db, [p.device.id]);
    else if (result === 'later' && p.attempts < MAX_ATTEMPTS)
      await pushRepo.later(ctx.db, p.id, new Date(now.getTime() + waitMs(p.attempts)));
    else await pushRepo.done(ctx.db, [p.id]);
    return result === 'sent';
  }

  const drain = (at?: Date) =>
    tenant.platform(async () => {
      await ctx.services.refresh();
      const account = firebaseAccount(ctx.services.get('push', null));
      let sent = 0;
      for (;;) {
        const now = at ?? new Date();
        const batch = await pushRepo.claim(ctx.db, now, new Date(now.getTime() + LEASE_MS), BATCH);
        if (!batch.length) return sent;
        if (!account) {
          // Switched off in the console: nothing piles up for later.
          await pushRepo.done(
            ctx.db,
            batch.map((p) => p.id),
          );
          continue;
        }
        const live = await liveSignIns(
          ctx.db,
          batch.map((p) => p.device.familyId),
        );
        for (let i = 0; i < batch.length; i += AT_ONCE) {
          const results = await Promise.all(
            batch
              .slice(i, i + AT_ONCE)
              .map((p) => one(p, account, live.has(p.device.familyId), now)),
          );
          sent += results.filter(Boolean).length;
        }
      }
    });

  let running = false;
  let again = false;
  const kick = (log: FastifyBaseLogger) => {
    again = true;
    if (running) return;
    running = true;
    void (async () => {
      while (again) {
        again = false;
        await drain();
      }
    })()
      .catch((err) => log.error({ err }, 'push notifications stopped'))
      .finally(() => {
        running = false;
      });
  };
  return { drain, kick };
}
