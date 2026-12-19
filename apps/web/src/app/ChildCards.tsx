import { t } from '../lib/i18n';
import { lazy, Suspense, useMemo, type ComponentType, type LazyExoticComponent } from 'react';
import { Skeleton } from '@usms/ui';
import { hasPermission, useBootstrap } from '../lib/bootstrap';
import { clientModules } from '../modules/_registry.gen';
import type { ChildCardProps, ClientChildCard } from './module-kit';

const lazyCache = new Map<string, LazyExoticComponent<ComponentType<ChildCardProps>>>();
const load = (id: string, c: ClientChildCard) => {
  if (!lazyCache.has(id)) lazyCache.set(id, lazy(c.component));
  return lazyCache.get(id)!;
};

/**
 * Cards other modules add to the parent home for the chosen child (attendance, later notices
 * and fees). Only modules that are on, and cards the parent has permission for.
 */
export function ChildCards(props: ChildCardProps) {
  const { data: boot } = useBootstrap();
  const cards = useMemo(() => {
    const on = new Set(boot?.modules.filter((m) => m.enabled).map((m) => m.key));
    return clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => Object.entries(m.childCards ?? {}))
      .filter(([, c]) => !c.permission || hasPermission(boot?.permissions, c.permission))
      .sort(([, a], [, b]) => a.order - b.order);
  }, [boot]);

  if (!cards.length) {
    return (
      <p className="text-center text-[0.929rem] text-muted">
        {t('Attendance, notices and fees will show here as your school turns them on.')}
      </p>
    );
  }
  return (
    <>
      {cards.map(([id, c]) => {
        const Card = load(id, c);
        return (
          <Suspense key={id} fallback={<Skeleton className="h-40" />}>
            <Card {...props} />
          </Suspense>
        );
      })}
    </>
  );
}
