import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import type { Bootstrap } from '@usms/shared';
import { Button, CountUp, Skeleton, SpotlightCard } from '@usms/ui';
import { iconFor } from '../../lib/icons';
import { linkTo } from '../../lib/link-to';
import type { DashboardNumber, DashboardWaiting } from '../module-kit';
import { quickActions } from './data';

/** Lines shown before "Show all": two rows on a wide screen, half a phone screen. */
const WAITING_SHOWN = 6;

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

/** Everything waiting on this person across modules, one line each, with where to deal with it. */
export function WaitingForYou({ items, loading }: { items: DashboardWaiting[]; loading: boolean }) {
  const [all, setAll] = useState(false);
  // Two entries may read the same endpoint (approve and pay a payroll): ask once.
  const unique = [...new Map(items.map((w) => [JSON.stringify(w.queryKey), w])).values()];
  const results = useQueries({
    queries: unique.map((w) => ({ queryKey: w.queryKey, queryFn: w.load })),
  });
  const of = (w: DashboardWaiting) =>
    results[unique.findIndex((u) => JSON.stringify(u.queryKey) === JSON.stringify(w.queryKey))];
  const busy = loading || results.some((r) => r.isPending);
  const failed = results.filter((r) => r.isError);
  const rows = items
    .flatMap((w) => {
      const r = of(w);
      return r?.data === undefined ? [] : w.rows(r.data);
    })
    .filter((r) => r.count > 0);

  if (!loading && !items.length) return null;
  return (
    <section aria-labelledby="waiting-heading" className="flex flex-col gap-3">
      <h2 id="waiting-heading" className="text-lg font-semibold">
        Waiting for you
      </h2>
      {rows.length ? (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {rows
            .slice(0, all || rows.length <= WAITING_SHOWN + 1 ? undefined : WAITING_SHOWN)
            .map((r) => (
              <li key={`${r.to} ${r.label}`}>
                <Link
                  {...linkTo(r.to)}
                  className={`flex min-h-14 items-center gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 px-4 py-2 transition-colors duration-[120ms] hover:border-border-strong hover:bg-surface-2 ${focus}`}
                >
                  <span className="min-w-8 font-display text-xl font-semibold tabular text-brand-text">
                    {r.count}
                  </span>
                  <span className="min-w-0 flex-1 text-sm leading-snug">{r.label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
        </ul>
      ) : busy ? (
        <Skeleton className="h-14 w-full" aria-busy />
      ) : failed.length ? null : (
        <p className="flex items-center gap-2 text-sm text-muted">
          <CircleCheck className="size-4 text-success" aria-hidden /> Nothing is waiting for you.
        </p>
      )}
      {!all && rows.length > WAITING_SHOWN + 1 ? (
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 self-start sm:min-h-8"
          onClick={() => setAll(true)}
        >
          Show {rows.length - WAITING_SHOWN} more
        </Button>
      ) : null}
      {failed.length ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted">
          Some of this list didn't load.
          <Button
            size="sm"
            variant="outline"
            onClick={() => failed.forEach((r) => void r.refetch())}
          >
            Try again
          </Button>
        </p>
      ) : null}
    </section>
  );
}

function NumberTile({ n }: { n: DashboardNumber }) {
  const q = useQuery({ queryKey: n.queryKey, queryFn: n.load });
  const Icon = iconFor(n.icon);
  const d = q.data === undefined ? undefined : n.show(q.data);
  if (d === null) return null;
  return (
    <li className="min-w-0">
      <SpotlightCard className="h-full">
        <Link
          {...linkTo(n.to)}
          className={`relative flex h-full flex-col gap-2 rounded-[inherit] p-4 hover:bg-surface-2/60 ${focus}`}
        >
          <span className="flex items-start justify-between gap-2 text-[0.929rem] font-medium text-muted">
            {n.title}
            <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          </span>
          {d ? (
            <>
              <CountUp
                value={d.value}
                format={d.format}
                step={d.step}
                className="font-display text-2xl font-semibold sm:text-3xl"
              />
              <span className="text-xs text-muted">{d.hint}</span>
            </>
          ) : q.isError ? (
            <span className="text-sm text-muted">Didn't load</span>
          ) : (
            <Skeleton className="h-13 w-2/3" />
          )}
        </Link>
      </SpotlightCard>
    </li>
  );
}

/** One number a tile, each opening the page it comes from. */
export function TodaysNumbers({ items }: { items: DashboardNumber[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="numbers-heading" className="flex flex-col gap-3">
      <h2 id="numbers-heading" className="text-lg font-semibold">
        At a glance
      </h2>
      <ul data-accent-cards className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.map((n) => (
          <NumberTile key={n.id} n={n} />
        ))}
      </ul>
    </section>
  );
}

/** Buttons for what this person does most. */
export function QuickActions({ boot }: { boot: Bootstrap | undefined }) {
  const items = quickActions(boot);
  if (!items.length) return null;
  return (
    <nav aria-labelledby="quick-heading" className="flex flex-col gap-3">
      <h2 id="quick-heading" className="text-lg font-semibold">
        Quick actions
      </h2>
      <ul className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {items.map((c) => {
          const Icon = iconFor(c.quick.icon);
          return (
            <li key={c.id}>
              <Link
                {...linkTo(c.to)}
                className={`flex h-full min-h-11 items-center gap-2.5 rounded-[var(--radius-input)] border border-border bg-surface-1 px-3.5 py-2 text-sm font-medium transition-colors duration-[120ms] hover:border-border-strong hover:bg-surface-2 ${focus}`}
              >
                <Icon className="size-4 shrink-0 text-brand-text" strokeWidth={1.75} aria-hidden />
                {c.quick.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
