import { Link } from '@tanstack/react-router';
import { ArrowRight, Check, EyeOff, Rocket } from 'lucide-react';
import type { SetupStep } from '@usms/shared';
import { Button, Card, Skeleton, cn, toast } from '@usms/ui';
import { CORE_PERMISSIONS } from '@usms/shared';
import { hasPermission, useBootstrap } from '../lib/bootstrap';
import { useSetupGuide, useUpdateSetup } from '../lib/queries';

/**
 * "Get your school ready" on the dashboard: the setup steps of the school's modules, ticking
 * themselves as the data arrives. Shown to whoever runs the school profile until every step is
 * done or someone hides it (Settings → Setup guide shows it again).
 */
export function SetupGuideCard() {
  const { data: boot } = useBootstrap();
  const allowed = hasPermission(boot?.permissions, CORE_PERMISSIONS.profileManage);
  const q = useSetupGuide(allowed);
  const update = useUpdateSetup();
  if (!allowed) return null;
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError || !q.data) return null;
  const g = q.data;
  if (g.hidden || g.total === 0 || g.done === g.total) return null;
  const next = g.steps.find((s) => !s.done)?.key;
  const pct = Math.round((g.done / g.total) * 100);

  return (
    <Card className="overflow-hidden p-0" aria-labelledby="setup-h">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand/15 text-brand-text">
            <Rocket className="size-4" aria-hidden />
          </span>
          <div>
            <h2 id="setup-h" className="font-semibold">
              Get your school ready
            </h2>
            <p className="text-sm text-muted">
              {g.done} of {g.total} done. Each step ticks itself when it's done.
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          loading={update.isPending && update.variables?.hidden === true}
          onClick={() =>
            update.mutate(
              { hidden: true },
              { onSuccess: () => toast.success('Hidden. Settings → Setup guide shows it again.') },
            )
          }
        >
          <EyeOff aria-hidden /> Hide
        </Button>
      </div>
      <div
        className="h-1 bg-surface-2"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-brand transition-[width] motion-reduce:transition-none"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ol className="divide-y divide-border">
        {g.steps.map((s, i) => (
          <StepRow key={s.key} n={i + 1} step={s} current={s.key === next} />
        ))}
      </ol>
    </Card>
  );
}

function StepRow({ n, step, current }: { n: number; step: SetupStep; current: boolean }) {
  const update = useUpdateSetup();
  const busy = update.isPending && update.variables?.mark?.key === step.key;
  const mark = (done: boolean) => update.mutate({ mark: { key: step.key, done } });
  return (
    <li
      className={cn('flex flex-wrap items-center gap-3 px-5 py-3.5', current && 'bg-surface-2/60')}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums',
          step.done
            ? 'border-success/40 bg-success/15 text-success'
            : current
              ? 'border-brand text-brand-text'
              : 'border-border text-muted',
        )}
      >
        {step.done ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn('font-medium', step.done && 'text-muted line-through decoration-muted/50')}
        >
          {step.title}
          <span className="sr-only">{step.done ? ' (done)' : ''}</span>
        </p>
        {!step.done ? <p className="text-sm text-muted">{step.body}</p> : null}
      </div>
      <div className="flex items-center gap-1">
        {step.marked ? (
          <Button variant="ghost" size="sm" loading={busy} onClick={() => mark(false)}>
            Undo
          </Button>
        ) : !step.done ? (
          <>
            <Button variant="ghost" size="sm" loading={busy} onClick={() => mark(true)}>
              Skip
            </Button>
            {step.canDo ? (
              <Button asChild variant={current ? 'primary' : 'outline'} size="sm">
                <Link to={step.path} hash={step.hash ?? undefined}>
                  {current ? 'Start' : 'Open'} <ArrowRight aria-hidden />
                </Link>
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    </li>
  );
}

/** Settings: the guide's progress, and showing it on the dashboard again after hiding. */
export function SetupGuideSetting() {
  const q = useSetupGuide();
  const update = useUpdateSetup();
  if (!q.data || q.data.total === 0) return null;
  const g = q.data;
  const finished = g.done === g.total;
  return (
    <section
      aria-labelledby="setup-setting-h"
      className="flex max-w-2xl flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <h2 id="setup-setting-h" className="font-medium">
          Setup guide
        </h2>
        <p className="text-sm text-muted">
          {finished
            ? `All ${g.total} steps done.`
            : `${g.done} of ${g.total} steps done. ${g.hidden ? 'Hidden from the dashboard.' : 'On the dashboard.'}`}
        </p>
      </div>
      {!finished ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start sm:self-auto"
          loading={update.isPending}
          onClick={() => update.mutate({ hidden: !g.hidden })}
        >
          {g.hidden ? 'Show on dashboard' : 'Hide from dashboard'}
        </Button>
      ) : null}
    </section>
  );
}
