import { blockingDependents, planEnable } from '@usms/module-kit';
import {
  CORE_PERMISSIONS,
  type Bootstrap,
  type ModuleSummary,
  type ParentLanguage,
} from '@usms/shared';
import { coloursOf, lightShadeOf } from '../../../platform/schools.js';
import { tenant } from '../../../platform/tenant.js';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { MODULES_CHANNEL } from '../../../platform/registry/notify.js';
import { permissionList } from '../../core-rbac/index.js';
import { getBootstrapSettings } from '../../core-settings/index.js';
import { modulesRepo } from '../repo/modules.repo.js';

export function createModulesService(ctx: PlatformContext, instanceId: string) {
  const { registry } = ctx;

  const afterChange = async (keys: string[]) => {
    await registry.reload();
    ctx.sse.broadcast('modules.changed', { keys });
  };

  return {
    async bootstrap(p: Principal): Promise<Bootstrap> {
      const school = await ctx.schools.byId(tenant.requireSchoolId());
      const own = await getBootstrapSettings(ctx.db, ctx.config.SCHOOL_NAME);
      return {
        user: {
          id: p.userId,
          name: p.name,
          email: p.email,
          roles: p.roles,
          theme: p.theme,
          locale: p.locale,
          mustChangePassword: p.mustChangePassword,
          twoStep: p.twoStep,
        },
        modules: registry.list().map((m) => ({
          key: m.key,
          name: m.name,
          group: m.group,
          icon: m.icon,
          version: m.version,
          enabled: m.enabled,
          readOnly: ctx.billing.isReadOnly(m.key),
        })),
        flags: registry.flags(),
        permissions: permissionList(p),
        billing: p.permissions.has(CORE_PERMISSIONS.moduleManage) ? ctx.billing.notice() : null,
        settings: {
          ...own,
          school: { ...own.school, code: school!.slug },
          colours: coloursOf(school?.colours ?? []),
          lightShade: lightShadeOf(school?.lightShade),
          parentLanguages: (school?.parentLanguages ?? []) as ParentLanguage[],
        },
      };
    },

    get(key: string): ModuleSummary {
      if (!registry.get(key)) throw errors.notFound('Module');
      return registry.summary(key);
    },

    /**
     * Enable: auto-enables missing dependencies (MODULES.md §1 rule 3).
     * Disable: blocked while enabled modules depend on it → 409 DEPENDENCY_ACTIVE.
     * Every state change is audited in the same transaction.
     */
    async setEnabled(key: string, enabled: boolean, meta: AuditRequestMeta) {
      const m = registry.get(key);
      if (!m) throw errors.notFound('Module');
      if (m.locked)
        throw new AppError('MODULE_LOCKED', 409, `${m.name} is a core module and is always on.`);
      if (registry.isEnabled(key) === enabled)
        return { module: registry.summary(key), enabledDependencies: [] };

      const on = registry.enabledKeys();
      let changed: string[];
      let enabledDependencies: string[] = [];
      if (enabled) {
        enabledDependencies = planEnable(registry.manifests, on, key);
        changed = [...enabledDependencies, key];
      } else {
        const blockedBy = blockingDependents(registry.manifests, on, key);
        if (blockedBy.length) {
          throw new AppError('DEPENDENCY_ACTIVE', 409, `Turn off ${blockedBy.join(', ')} first.`, {
            blockedBy,
          });
        }
        changed = [key];
      }

      await ctx.db.$transaction(async (tx) => {
        for (const k of changed) {
          await modulesRepo.setEnabled(tx, k, enabled, meta.actorId);
          await ctx.audit.record(tx, meta, {
            action: enabled ? 'module.enable' : 'module.disable',
            entity: 'module',
            entityId: k,
            before: { enabled: !enabled },
            after: { enabled, ...(k !== key ? { reason: `dependency of ${key}` } : {}) },
          });
        }
        await ctx.events.publish(tx, 'system.module.toggled', { key, enabled, changed });
        await modulesRepo.notify(tx, MODULES_CHANNEL, instanceId);
      });
      await afterChange(changed);
      return { module: registry.summary(key), enabledDependencies };
    },

    async setFlag(key: string, enabled: boolean, meta: AuditRequestMeta) {
      const owner = registry.manifests.find((m) => m.flags?.some((f) => f.key === key));
      if (!owner) throw errors.notFound('Flag');
      if (!registry.isEnabled(owner.key)) throw errors.moduleDisabled(owner.key, owner.name);
      const before = registry.summary(owner.key).flags.find((f) => f.key === key)!.enabled;
      await ctx.db.$transaction(async (tx) => {
        await modulesRepo.setFlag(tx, key, enabled, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'flag.update',
          entity: 'feature_flag',
          entityId: key,
          before: { enabled: before },
          after: { enabled },
        });
        await ctx.events.publish(tx, 'system.flag.toggled', { key, enabled });
        await modulesRepo.notify(tx, MODULES_CHANNEL, instanceId);
      });
      await afterChange([owner.key]);
      return registry.summary(owner.key);
    },
  };
}
