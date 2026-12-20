import { lazy, Suspense, useMemo } from 'react';
import { Eye } from 'lucide-react';
import { Skeleton } from '@usms/ui';
import { useBootstrap, useCan } from '../../lib/bootstrap';
import type { ClientRoute } from '../module-kit';
import { ModuleOffPage, NoAccessPage } from '../pages/StatusPages';

const cache = new Map<string, ReturnType<typeof lazy>>();

/** Disabled module → friendly page, and its JS chunk is never downloaded. */
export function ModuleGate({ moduleKey, route }: { moduleKey: string; route: ClientRoute }) {
  const { data, isLoading } = useBootstrap();
  const can = useCan(route.permission);
  const Comp = useMemo(() => {
    let c = cache.get(route.path);
    if (!c) {
      c = lazy(route.component);
      cache.set(route.path, c);
    }
    return c;
  }, [route]);

  if (isLoading || !data) return <PageSkeleton />;
  const mod = data.modules.find((m) => m.key === moduleKey);
  if (!mod?.enabled) return <ModuleOffPage name={mod?.name ?? moduleKey} />;
  if (!can) return <NoAccessPage />;
  return (
    <>
      {mod.readOnly ? (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-[var(--radius-input)] border border-border bg-surface-2 px-3 py-2 text-sm text-muted print:hidden"
        >
          <Eye className="size-4 shrink-0" aria-hidden />
          {mod.name} is view only right now. You can look, print and download, but changes aren't
          saved.
        </p>
      ) : null}
      <Suspense fallback={<PageSkeleton />}>
        <Comp />
      </Suspense>
    </>
  );
}

export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-36 sm:col-span-2" />
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
    </div>
  );
}
