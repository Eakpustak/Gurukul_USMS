import {
  FEES_FLAGS,
  type GatewayProvider,
  type OnlineFeeRule,
  type OnlineKeyCheck,
  type OnlineSettings,
  type OnlineSettingsPutSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { createGateway, GatewayError, type PaymentGateway } from '../integrations/index.js';
import { onlineRepo } from '../repo/online.repo.js';

type Put = z.output<typeof OnlineSettingsPutSchema>;

const notReady = () =>
  new AppError('CONFLICT', 409, "The school hasn't finished setting up online payments.");

/** The school's gateway account and keys (fees slice 11, ADR-023). */
export function gatewayService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});
  const open = (sealed: string) => ctx.secrets.open(sealed, tenant.requireSchoolId());

  async function account() {
    return onlineRepo.account(ctx.db);
  }

  // Cashfree signs webhooks with the secret key: it needs no webhook secret of its own.
  const ready = (a: Awaited<ReturnType<typeof account>>) =>
    Boolean(
      a?.keyId &&
      a.keySecretEnc &&
      (a.provider === 'cashfree' || a.webhookSecretEnc) &&
      (a.provider !== 'phonepe' || a.clientVersion),
    );

  return {
    account,
    ready,

    /** The school's gateway with its keys, or 409 when it isn't set up. */
    async gateway(): Promise<{ gateway: PaymentGateway; onlineFee: OnlineFeeRule | null }> {
      const a = await account();
      if (!a || !ready(a)) throw notReady();
      let keySecret: string;
      let webhookSecret: string | null;
      try {
        keySecret = open(a.keySecretEnc!);
        webhookSecret = a.webhookSecretEnc ? open(a.webhookSecretEnc) : null;
      } catch {
        // SECRETS_KEY changed or missing: the keys have to be entered again.
        throw notReady();
      }
      return {
        gateway: createGateway(a.provider as GatewayProvider, {
          keyId: a.keyId,
          keySecret,
          webhookSecret,
          sandbox: a.sandbox,
          clientVersion: a.clientVersion,
        }),
        onlineFee: (a.onlineFee as OnlineFeeRule | null) ?? null,
      };
    },

    /** Online payments are offered to parents: both flags on and keys complete. */
    async live() {
      if (
        !ctx.registry.flag(FEES_FLAGS.onlinePayments) ||
        !ctx.registry.flag(FEES_FLAGS.parentView)
      )
        return false;
      return ready(await account());
    },

    async settings(): Promise<OnlineSettings> {
      const a = await account();
      const slug = (await ctx.schools.byId(tenant.requireSchoolId()))?.slug ?? null;
      return {
        provider: (a?.provider as GatewayProvider | undefined) ?? null,
        keyId: a?.keyId ?? null,
        hasKeySecret: Boolean(a?.keySecretEnc),
        hasWebhookSecret: Boolean(a?.webhookSecretEnc),
        testMode: a
          ? a.provider === 'razorpay'
            ? a.keyId.startsWith('rzp_test_')
            : a.sandbox
          : false,
        clientVersion: a?.clientVersion ?? null,
        onlineFee: (a?.onlineFee as OnlineFeeRule | null | undefined) ?? null,
        webhookPath: a && slug ? `/api/v1/fees/online/webhooks/${a.provider}/${slug}` : null,
        flagOn: ctx.registry.flag(FEES_FLAGS.onlinePayments),
        parentViewOn: ctx.registry.flag(FEES_FLAGS.parentView),
        canStoreSecrets: ctx.secrets.available,
        ready: ready(a),
        updatedAt: a?.updatedAt.toISOString() ?? null,
      };
    },

    /** Save keys and the convenience fee. Blank secrets keep the saved ones. */
    async put(body: Put, meta: AuditRequestMeta): Promise<OnlineSettings> {
      if ((body.keySecret || body.webhookSecret) && !ctx.secrets.available)
        throw new AppError(
          'CONFLICT',
          409,
          "The server can't store gateway keys yet (SECRETS_KEY isn't set). Ask your administrator.",
        );
      const schoolId = tenant.requireSchoolId();
      const before = await account();
      // A different gateway needs its own secrets.
      const switching = before && before.provider !== body.provider;
      await ctx.db.$transaction(async (tx) => {
        await onlineRepo.saveAccount(tx, {
          provider: body.provider,
          keyId: body.keyId,
          sandbox: body.provider === 'razorpay' ? body.keyId.startsWith('rzp_test_') : body.sandbox,
          clientVersion: body.provider === 'phonepe' ? body.clientVersion : null,
          ...(body.keySecret ? { keySecretEnc: ctx.secrets.seal(body.keySecret, schoolId) } : {}),
          ...(body.webhookSecret
            ? { webhookSecretEnc: ctx.secrets.seal(body.webhookSecret, schoolId) }
            : {}),
          ...(switching && !body.keySecret ? { keySecretEnc: null } : {}),
          ...(switching && !body.webhookSecret ? { webhookSecretEnc: null } : {}),
          onlineFee: body.onlineFee,
          updatedBy: meta.actorId,
        });
        // Secrets never go into the audit log; only that they changed.
        await ctx.audit.record(tx, meta, {
          action: 'fees.gateway.update',
          entity: 'fee_gateway_account',
          before: before
            ? {
                provider: before.provider,
                keyId: before.keyId,
                sandbox: before.sandbox,
                clientVersion: before.clientVersion,
                onlineFee: before.onlineFee,
              }
            : null,
          after: {
            provider: body.provider,
            keyId: body.keyId,
            sandbox:
              body.provider === 'razorpay' ? body.keyId.startsWith('rzp_test_') : body.sandbox,
            clientVersion: body.provider === 'phonepe' ? body.clientVersion : null,
            onlineFee: body.onlineFee,
            keySecretChanged: Boolean(body.keySecret),
            webhookSecretChanged: Boolean(body.webhookSecret),
          },
        });
      });
      changed();
      return this.settings();
    },

    /** Try the saved keys against the gateway. */
    async check(): Promise<OnlineKeyCheck> {
      const { gateway } = await this.gateway();
      try {
        await gateway.checkKeys();
        return { ok: true, message: 'The keys work.' };
      } catch (e) {
        if (e instanceof GatewayError) return { ok: false, message: e.message };
        throw e;
      }
    },
  };
}
