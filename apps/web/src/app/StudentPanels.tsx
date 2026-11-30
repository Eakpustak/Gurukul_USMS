import { lazy, Suspense, useMemo, type ComponentType, type LazyExoticComponent } from 'react';
import { Skeleton } from '@usms/ui';
import { hasPermission, useBootstrap } from '../lib/bootstrap';
import { clientModules } from '../modules/_registry.gen';
import type { ClientStudentPanel, StudentPanelProps } from './module-kit';

const lazyCache = new Map<string, LazyExoticComponent<ComponentType<StudentPanelProps>>>();
const load = (id: string, p: ClientStudentPanel) => {
  if (!lazyCache.has(id)) lazyCache.set(id, lazy(p.component));
  return lazyCache.get(id)!;
};

/**
 * Panels other modules add to a student's profile (attendance year, later fees and marks).
 * Only modules that are on, and panels the viewer has permission for. Renders nothing otherwise.
 */
export function StudentPanels(props: StudentPanelProps) {
  const { data: boot } = useBootstrap();
  const panels = useMemo(() => {
    const on = new Set(boot?.modules.filter((m) => m.enabled).map((m) => m.key));
    return clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => Object.entries(m.studentPanels ?? {}))
      .filter(([, p]) => !p.permission || hasPermission(boot?.permissions, p.permission))
      .sort(([, a], [, b]) => a.order - b.order);
  }, [boot]);

  return (
    <>
      {panels.map(([id, p]) => {
        const Panel = load(id, p);
        return (
          <Suspense key={id} fallback={<Skeleton className="h-48" />}>
            <Panel {...props} />
          </Suspense>
        );
      })}
    </>
  );
}
