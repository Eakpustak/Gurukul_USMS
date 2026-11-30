import { useQuery } from '@tanstack/react-query';
import type { Bootstrap } from '@usms/shared';
import { api, unwrap } from './api';

export const bootstrapKey = ['bootstrap'] as const;

export function useBootstrap() {
  return useQuery({
    queryKey: bootstrapKey,
    queryFn: () => unwrap(api.GET('/api/v1/system/bootstrap')) as Promise<Bootstrap>,
    staleTime: 30_000,
  });
}

/** `perm` matches `key` or any scoped `key:<scope>` entry. UI hint only — the server decides. */
export function hasPermission(permissions: readonly string[] | undefined, perm: string): boolean {
  if (!permissions) return false;
  return permissions.some((p) => p === perm || p.startsWith(`${perm}:`));
}

export function useCan(perm: string | undefined): boolean {
  const { data } = useBootstrap();
  return perm ? hasPermission(data?.permissions, perm) : true;
}

export function useModuleEnabled(key: string): boolean | undefined {
  const { data } = useBootstrap();
  return data?.modules.find((m) => m.key === key)?.enabled;
}

/** A feature flag's state for this school (from bootstrap). */
export function useFlag(key: string): boolean {
  const { data } = useBootstrap();
  return data?.flags[key] === true;
}
