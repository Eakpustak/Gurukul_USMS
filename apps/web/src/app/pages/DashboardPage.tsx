import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from '@tanstack/react-router';
import { Activity, ArrowUpRight, Blocks, CalendarRange, ShieldCheck, Zap } from 'lucide-react';
import { lazy, Suspense, useMemo, type ReactNode } from 'react';
import { CORE_PERMISSIONS } from '@usms/shared';
import { Avatar, Badge, Button, cn, Kbd, Ring, Skeleton, SpotlightCard } from '@usms/ui';
import { useAuth } from '../../lib/auth';
import { hasPermission, useBootstrap } from '../../lib/bootstrap';
import { describeAudit } from '../../lib/audit-text';
import { formatIst, formatToday, greeting, timeAgo } from '../../lib/format';
import { useAudit } from '../../lib/queries';
import { clientModules } from '../../modules/_registry.gen';
import type { ClientWidget } from '../module-kit';
import { roleLabel } from '../shell/TopBar';
import { adminNav } from '../shell/nav';
import { iconFor } from '../../lib/icons';

const SIZE: Record<ClientWidget['size'], string> = {
  '1x1': 'lg:col-span-1',
  '2x1': 'sm:col-span-2',
  '2x2': 'sm:col-span-2 lg:row-span-2',
};

function Tile({
  title,
  icon,
  children,
  className,
  action,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <SpotlightCard className={cn('flex flex-col gap-4 p-5', className)}>
      <div className="relative flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-sans text-[0.929rem] font-medium tracking-normal text-muted [&_svg]:size-4">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      <div className="relative flex-1">{children}</div>
    </SpotlightCard>
  );
}

const widgetCache = new Map<string, ReturnType<typeof lazy>>();
function Widget({ id, w }: { id: string; w: ClientWidget }) {
  let C = widgetCache.get(id);
  if (!C) {
    C = lazy(w.component);
    widgetCache.set(id, C);
  }
  return (
    <Tile title={w.title} className={SIZE[w.size]}>
      <Suspense fallback={<Skeleton className="h-16 w-full" />}>
        <C />
      </Suspense>
    </Tile>
  );
}

function ReadyTile() {
  const q = useQuery({
    queryKey: ['ready'],
    queryFn: async () => {
      const res = await fetch('/ready');
      return { ok: res.ok, at: new Date().toISOString() };
    },
    refetchInterval: 60_000,
  });
  return (
    <Tile title="System" icon={<Activity />}>
      {q.isLoading ? (
        <Skeleton className="h-10 w-32" />
      ) : (
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-2 font-display text-2xl font-semibold">
            <span
              className={cn('size-2.5 rounded-full', q.data?.ok ? 'bg-success' : 'bg-danger')}
              aria-hidden
            />
            {q.data?.ok ? 'All good' : 'Needs a look'}
          </p>
          <p className="text-xs text-muted">
            {q.data ? `Checked ${timeAgo(q.data.at)}` : 'Not checked yet'}
          </p>
        </div>
      )}
    </Tile>
  );
}

function ActivityTile({ moduleName }: { moduleName: (k: string) => string }) {
  const q = useAudit({}, 6);
  const rows = q.data?.pages[0]?.data ?? [];
  return (
    <Tile
      title="Recent activity"
      className="sm:col-span-2 lg:row-span-2"
      action={
        <Link to="/audit" className="flex items-center gap-1 text-xs text-muted hover:text-text">
          Audit log <ArrowUpRight className="size-3" />
        </Link>
      }
    >
      {q.isLoading ? (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing yet. Changes anyone makes will show up here.</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3">
              <Avatar name={r.actorName ?? 'System'} className="size-7 text-[0.714rem]" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="leading-snug">
                  <span className="font-medium">{r.actorName ?? 'System'}</span>{' '}
                  <span className="text-muted">{describeAudit(r, moduleName)}</span>
                </p>
                <time dateTime={r.at} title={formatIst(r.at)} className="text-xs text-muted">
                  {timeAgo(r.at)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Tile>
  );
}

/** Shortcuts to the admin pages this person can open — real routes only. */
function QuickActions({ perms }: { perms: readonly string[] | undefined }) {
  const { data: boot } = useBootstrap();
  const items = adminNav(boot);
  if (!items.length || !perms) return null;
  return (
    <Tile title="Jump to" icon={<Zap />} className="lg:row-span-2">
      <ul className="-mx-2 flex flex-col">
        {items.map((i) => {
          const Icon = iconFor(i.icon);
          return (
            <li key={i.to}>
              <Link
                to={i.to}
                className="flex h-9 items-center gap-2.5 rounded-[var(--radius-input)] px-2 text-sm hover:bg-surface-2"
              >
                <Icon className="size-4 text-muted" strokeWidth={1.75} aria-hidden />
                <span className="flex-1">{i.label}</span>
                {i.shortcut ? <Kbd>{i.shortcut}</Kbd> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </Tile>
  );
}

/** Parents (portal roles only) land on their family home instead of the staff dashboard. */
export function DashboardPage() {
  const { user } = useAuth();
  const portalOnly = Boolean(
    user?.roles.length && user.roles.every((r) => r === 'parent' || r === 'student'),
  );
  if (portalOnly) return <Navigate to={'/family' as string} replace />;
  return <StaffDashboard />;
}

function StaffDashboard() {
  const { user } = useAuth();
  const { data: boot } = useBootstrap();
  const perms = boot?.permissions;
  const optional = boot?.modules.filter((m) => !m.key.startsWith('core.')) ?? [];
  const on = optional.filter((m) => m.enabled);
  const canAudit = hasPermission(perms, CORE_PERMISSIONS.auditRead);
  const canModules = hasPermission(perms, CORE_PERMISSIONS.moduleRead);
  const moduleName = (k: string) => boot?.modules.find((m) => m.key === k)?.name ?? k;

  const widgets = useMemo(() => {
    const enabled = new Set(on.map((m) => m.key));
    return clientModules
      .filter((m) => enabled.has(m.key))
      .flatMap((m) => Object.entries(m.widgets ?? {}))
      .filter(([, w]) => !w.permission || hasPermission(perms, w.permission));
  }, [on, perms]);

  const name = boot?.user.name ?? user?.name ?? '';

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">{formatToday()}</p>
        <h1 className="text-2xl font-semibold tracking-[-0.03em] sm:text-[2.286rem]">
          {greeting(name)}
        </h1>
      </header>

      {!boot?.settings.academicYear && hasPermission(perms, CORE_PERMISSIONS.yearManage) ? (
        <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CalendarRange className="mt-0.5 size-5 shrink-0 text-brand-text" aria-hidden />
            <div>
              <p className="font-medium">Set up your academic year</p>
              <p className="text-sm text-muted">
                Classes, attendance and fees all hang off the current year. It takes a minute.
              </p>
            </div>
          </div>
          <Button asChild variant="primary" size="sm" className="self-start sm:self-auto">
            <Link to="/settings">Open settings</Link>
          </Button>
        </div>
      ) : null}

      <section
        aria-label="Overview"
        className="grid grid-cols-1 sm:auto-rows-[minmax(152px,auto)] gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {widgets.map(([id, w]) => (
          <Widget key={id} id={id} w={w} />
        ))}

        {canModules ? (
          <Tile
            title="Modules"
            icon={<Blocks />}
            className="sm:col-span-2"
            action={
              <Link
                to="/modules"
                className="flex items-center gap-1 text-xs text-muted hover:text-text"
              >
                Manage <ArrowUpRight className="size-3" />
              </Link>
            }
          >
            <div className="flex items-center gap-5">
              <div className="relative grid place-items-center">
                <Ring
                  value={on.length}
                  max={optional.length}
                  size={72}
                  label={`${on.length} of ${optional.length} modules on`}
                />
                <span className="absolute font-display text-lg font-semibold tabular">
                  {on.length}
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-sm">
                  <span className="font-medium tabular">{on.length}</span> of{' '}
                  <span className="tabular">{optional.length}</span> optional modules on
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {on.length ? (
                    on.map((m) => (
                      <Badge key={m.key} tone="brand">
                        {m.name}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted">None yet — core is running.</span>
                  )}
                </div>
              </div>
            </div>
          </Tile>
        ) : null}

        {canAudit ? <ActivityTile moduleName={moduleName} /> : null}

        <ReadyTile />

        <QuickActions perms={perms} />

        <Tile title="Your access" icon={<ShieldCheck />}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(boot?.user.roles ?? []).map((r) => (
                <Badge key={r} tone="outline">
                  {roleLabel(r)}
                </Badge>
              ))}
            </div>
            <p className="text-xs text-muted">
              <span className="tabular">{perms?.length ?? 0}</span> permissions across enabled
              modules
            </p>
          </div>
        </Tile>

        {widgets.length === 0 ? (
          <div className="flex flex-col justify-between gap-4 rounded-[var(--radius-card)] border border-dashed border-border-strong p-5 sm:col-span-2">
            <div className="flex flex-col gap-1">
              <p className="font-display text-base font-semibold">
                This board fills up as modules come on
              </p>
              <p className="text-sm text-muted">
                Attendance, fees and notices each bring their own tiles: today's attendance,
                collections, what's due.
              </p>
            </div>
            {hasPermission(perms, CORE_PERMISSIONS.moduleManage) ? (
              <Button asChild variant="outline" size="sm" className="self-start">
                <Link to="/modules">Open Modules</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
