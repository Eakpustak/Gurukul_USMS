import { useQueries } from '@tanstack/react-query';
import { CORE_PERMISSIONS, type Bootstrap } from '@usms/shared';
import { hasPermission } from '../../lib/bootstrap';
import { clientModules } from '../../modules/_registry.gen';
import type { ClientCommand, ClientModule, ModuleDashboard } from '../module-kit';

const MAX_ACTIONS = 6;
const MAX_NUMBERS = 8;
const NONE: ModuleDashboard = { waiting: [], numbers: [] };

/** Principal and Super Admin: they hold every desk's permissions, but not the desk's work. */
const oversees = (perms: readonly string[] | undefined) =>
  hasPermission(perms, CORE_PERMISSIONS.auditRead);

/** Modules the school has on. */
export const enabledModules = (
  b: Bootstrap | undefined,
  modules: ClientModule[] = clientModules,
) => {
  const on = new Set(b?.modules.filter((m) => m.enabled).map((m) => m.key));
  return modules.filter((m) => on.has(m.key));
};

/** The first few things this person does most, from commands marked `quick`. */
export const quickActions = (b: Bootstrap | undefined, modules?: ClientModule[]) =>
  enabledModules(b, modules)
    .flatMap((m) => m.commands ?? [])
    .filter(
      (c): c is ClientCommand & { quick: NonNullable<ClientCommand['quick']> } =>
        !!c.quick &&
        !(c.quick.desk && oversees(b?.permissions)) &&
        [c.permission, c.quick.permission].every((p) => !p || hasPermission(b?.permissions, p)),
    )
    .sort((x, y) => x.quick.order - y.quick.order)
    .slice(0, MAX_ACTIONS);

/** Of all modules' entries, the ones this person may see, in order. */
export function pick(parts: ModuleDashboard[], perms: readonly string[] | undefined) {
  const all = oversees(perms);
  const mine = <T extends { permission: string; order: number; desk?: boolean }>(list: T[]) =>
    list
      .filter((x) => hasPermission(perms, x.permission) && !(x.desk && all))
      .sort((a, b) => a.order - b.order);
  return {
    waiting: mine(parts.flatMap((p) => p.waiting)),
    numbers: mine(parts.flatMap((p) => p.numbers)).slice(0, MAX_NUMBERS),
  };
}

/** Each enabled module's dashboard.ts, loaded here and nowhere else. */
export function useModuleDashboards(b: Bootstrap | undefined) {
  const modules = enabledModules(b).filter((m) => m.dashboard);
  return useQueries({
    queries: modules.map((m) => ({
      queryKey: ['dashboard', 'part', m.key],
      queryFn: async () => (await m.dashboard!()).dashboard,
      staleTime: Infinity,
      gcTime: Infinity,
    })),
    combine: (r) => ({
      loading: !b || r.some((x) => x.isPending),
      ...pick(
        r.map((x) => x.data ?? NONE),
        b?.permissions,
      ),
    }),
  });
}
