import type { SetupGuide } from '@usms/shared';
import type { z } from 'zod';
import type { SetupUpdateSchema } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import { errors } from '../../../platform/errors/index.js';
import { settingsRepo } from '../repo/settings.repo.js';

/**
 * Setup guide for new schools: the steps the enabled modules registered, each done by the
 * school's data or marked done by hand. Hiding it only takes it off the dashboard.
 */
export function setupService(ctx: PlatformContext) {
  async function view(who: Principal | null): Promise<SetupGuide> {
    const state = await settingsRepo.setupState(ctx.db);
    const rows = await ctx.setup.check(ctx.db, state?.setupMarked ?? []);
    const steps = rows.map(({ step, auto, marked }) => ({
      key: step.key,
      title: step.title,
      body: step.body,
      path: step.path,
      hash: step.hash ?? null,
      done: auto || marked,
      marked: marked && !auto,
      canDo: !who || !step.permission || who.permissions.has(step.permission),
    }));
    return {
      steps,
      done: steps.filter((s) => s.done).length,
      total: steps.length,
      hidden: Boolean(state?.setupHiddenAt),
    };
  }

  return {
    view,

    async update(who: Principal, body: z.output<typeof SetupUpdateSchema>, meta: AuditRequestMeta) {
      const state = await settingsRepo.setupState(ctx.db);
      if (!state) throw errors.notFound('School profile');
      let marked = state.setupMarked;
      if (body.mark) {
        if (!ctx.setup.active().some((s) => s.key === body.mark!.key))
          throw errors.notFound('Setup step');
        marked = body.mark.done
          ? [...new Set([...marked, body.mark.key])]
          : marked.filter((k) => k !== body.mark!.key);
      }
      const hiddenAt =
        body.hidden === undefined
          ? state.setupHiddenAt
          : body.hidden
            ? (state.setupHiddenAt ?? new Date())
            : null;
      await ctx.db.$transaction(async (tx) => {
        await settingsRepo.setSetup(tx, { setupHiddenAt: hiddenAt, setupMarked: marked });
        await ctx.audit.record(tx, meta, {
          action: 'settings.setup.update',
          entity: 'school_profile',
          entityId: null,
          before: { hidden: Boolean(state.setupHiddenAt), marked: state.setupMarked },
          after: { hidden: Boolean(hiddenAt), marked },
        });
      });
      return view(who);
    },
  };
}

/** Progress only (no principal), e.g. for the platform console. Run inside the school. */
export async function setupProgress(ctx: PlatformContext, db: Db) {
  const state = await settingsRepo.setupState(db);
  const rows = await ctx.setup.check(db, state?.setupMarked ?? []);
  return { done: rows.filter((r) => r.auto || r.marked).length, total: rows.length };
}
