import { t } from '../lib/i18n';
import { useRouterState } from '@tanstack/react-router';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { Card as Frame, Skeleton, cn, tabKeys } from '@usms/ui';
import { hasPermission, useBootstrap } from '../lib/bootstrap';
import { clientModules } from '../modules/_registry.gen';
import type { ChildCardProps, ClientChildCard } from './module-kit';

const lazyCache = new Map<string, LazyExoticComponent<ComponentType<ChildCardProps>>>();
const load = (id: string, c: ClientChildCard) => {
  if (!lazyCache.has(id)) lazyCache.set(id, lazy(c.component));
  return lazyCache.get(id)!;
};

/** Coming from the phone bar (`/family#diary.child`): bring that card into view. */
function useCardInView(ids: string[], show?: (id: string) => void) {
  const { hash, visit } = useRouterState({
    select: (s) => ({ hash: s.location.hash, visit: s.location.state.__TSR_key }),
    structuralSharing: true,
  });
  const ref = useRef<HTMLDivElement>(null);
  const here = ids.includes(hash);
  useEffect(() => {
    if (!here) return;
    show?.(hash);
    const go = () => ref.current?.scrollIntoView({ block: 'start' });
    go();
    // Cards above are still filling in: hold the place until the parent moves, at most 3 seconds.
    const grown = new ResizeObserver(go);
    grown.observe(document.body);
    const stop = () => grown.disconnect();
    const timer = setTimeout(stop, 3000);
    const moves = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    moves.forEach((m) => window.addEventListener(m, stop, { passive: true }));
    return () => {
      stop();
      clearTimeout(timer);
      moves.forEach((m) => window.removeEventListener(m, stop));
    };
    // `visit`: a second tap on the same place counts too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here, hash, visit]);
  return ref;
}

function OneCard({ id, card, ...props }: ChildCardProps & { id: string; card: ClientChildCard }) {
  const ref = useCardInView([id]);
  const Card = load(id, card);
  return (
    <div ref={ref} className="scroll-mt-20">
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Card {...props} />
      </Suspense>
    </div>
  );
}

/**
 * Cards other modules add to the parent home for the chosen child (attendance, later notices
 * and fees). Only modules that are on, and cards the parent has permission for.
 */
/** The cards this parent may see: modules that are on, cards they have permission for. */
export function useChildCards() {
  const { data: boot } = useBootstrap();
  return useMemo(() => {
    const on = new Set(boot?.modules.filter((m) => m.enabled).map((m) => m.key));
    return clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => Object.entries(m.childCards ?? {}))
      .filter(([, c]) => !c.permission || hasPermission(boot?.permissions, c.permission))
      .sort(([, a], [, b]) => a.order - b.order);
  }, [boot]);
}

/** One card on a page of its own (`/family/$card`, from the phone bar: #87). */
export function ChildCardAlone({
  id,
  card,
  ...props
}: ChildCardProps & { card: ClientChildCard; id: string }) {
  const Card = load(id, card);
  return (
    <Suspense fallback={<Skeleton className="h-40" />}>
      <Card {...props} />
    </Suspense>
  );
}

export function ChildCards(props: ChildCardProps) {
  const cards = useChildCards();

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
        return <OneCard key={id} id={id} card={c} {...props} />;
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
  const ids = cards.map(([key]) => key);
  const ref = useCardInView(ids, (key) => setAt(ids.indexOf(key)));
  return (
    <Frame ref={ref} className="flex scroll-mt-20 flex-col gap-4 p-5">
      <div
        role="tablist"
        className="flex gap-1 rounded-[var(--radius-input)] bg-surface-2 p-1"
        onKeyDown={tabKeys}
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
