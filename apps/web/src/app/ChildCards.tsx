import { t } from '../lib/i18n';
import {
  lazy,
  Suspense,
  useId,
  useMemo,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { Card as Frame, Skeleton, cn } from '@usms/ui';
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
  const seen = new Set<string>();
  return (
    <div data-accent-cards className="contents">
      {cards.map(([id, c]) => {
        const group = c.tab ? cards.filter(([, x]) => x.tab?.group === c.tab!.group) : [];
        if (group.length > 1) {
          // Shown once, where its first card would be.
          if (seen.has(c.tab!.group)) return null;
          seen.add(c.tab!.group);
          return <TabbedCard key={c.tab!.group} cards={group} {...props} />;
        }
        const Card = load(id, c);
        return (
          <Suspense key={id} fallback={<Skeleton className="h-40" />}>
            <Card {...props} />
          </Suspense>
        );
      })}
    </div>
  );
}

/** One card with a tab per module (issue #41: Diary and Homework). */
function TabbedCard({
  cards,
  ...props
}: ChildCardProps & { cards: Array<[string, ClientChildCard]> }) {
  const base = useId();
  const [at, setAt] = useState(0);
  const [id, c] = cards[at] ?? cards[0]!;
  const Body = load(id, c);
  return (
    <Frame className="flex flex-col gap-4 p-5">
      <div
        role="tablist"
        className="flex gap-1 rounded-[var(--radius-input)] bg-surface-2 p-1"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          const next = (at + step + cards.length) % cards.length;
          setAt(next);
          document.getElementById(`${base}-tab-${next}`)?.focus();
        }}
      >
        {cards.map(([key, x], i) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${base}-tab-${i}`}
            aria-selected={i === at}
            aria-controls={`${base}-panel`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setAt(i)}
            className={cn(
              'min-h-10 flex-1 rounded-[8px] px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand',
              i === at ? 'bg-surface-1 text-text shadow-card' : 'text-muted hover:text-text',
            )}
          >
            {t(x.tab!.label)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${at}`}>
        <Suspense fallback={<Skeleton className="h-40" />}>
          <Body {...props} embedded />
        </Suspense>
      </div>
    </Frame>
  );
}
