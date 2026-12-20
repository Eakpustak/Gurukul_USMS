import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from '@tanstack/react-router';
import { Activity, ArrowUpRight, Blocks } from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { CORE_PERMISSIONS, type Bootstrap } from '@usms/shared';
import { Avatar, cn, EmptyState, Ring, Skeleton, SpotlightCard } from '@usms/ui';
import { apiUrl } from '../../lib/address';
import { describeAudit } from '../../lib/audit-text';
import { useAuth } from '../../lib/auth';
import { hasPermission, useBootstrap } from '../../lib/bootstrap';
import { formatIst, formatToday, greeting, timeAgo } from '../../lib/format';
import { linkTo } from '../../lib/link-to';
import { useAudit } from '../../lib/queries';
import { enabledModules, useModuleDashboards } from '../dashboard/data';
import { QuickActions, TodaysNumbers, WaitingForYou } from '../dashboard/parts';
import type { ClientWidget } from '../module-kit';
import { SetupGuideCard } from '../SetupGuide';
import { isPortal } from '../shell/nav';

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
    <Tile
      title={w.title}
      className="mb-4 min-h-28 break-inside-avoid"
      action={
        w.link ? (
          <Link
            {...linkTo(w.link.to)}
            className="-my-3 flex min-h-11 items-center gap-1 text-xs text-muted hover:text-text"
          >
            {w.link.label} <ArrowUpRight className="size-3" aria-hidden />
          </Link>
        ) : undefined
      }
    >
      <Suspense fallback={<Skeleton className="h-28 w-full" />}>
        <C />
      </Suspense>
    </Tile>
  );
}

function ReadyTile() {
  const q = useQuery({
    queryKey: ['ready'],
    queryFn: async () => {
      const res = await fetch(apiUrl('/ready'));
      return { ok: res.ok, at: new Date().toISOString() };
    },
    refetchInterval: 60_000,
  });
  return (
    <Tile title="Server" icon={<Activity />}>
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
      action={
        <Link
          to="/audit"
          className="-my-3 flex min-h-11 items-center gap-1 text-xs text-muted hover:text-text"
        >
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

/** Parents (portal roles only) land on their family home instead of the staff dashboard. */
export function DashboardPage() {
  const { user } = useAuth();
  if (isPortal(user?.roles)) return <Navigate to={'/family' as string} replace />;
  return <StaffDashboard />;
}

const place = (w: ClientWidget, b: Bootstrap | undefined) =>
  w.teaching && !b?.user.roles.some((r) => r === 'teacher' || r === 'class_teacher')
    ? 1000
    : w.order;

const panelWidgets = (b: Bootstrap | undefined) =>
  enabledModules(b)
    .flatMap((m) => Object.entries(m.widgets ?? {}))
    .filter(([, w]) => !w.permission || hasPermission(b?.permissions, w.permission))
    .sort(([, x], [, y]) => place(x, b) - place(y, b));

/**
 * Staff home (design decision 5): what waits for this person, today's numbers, their quick
 * actions, then the modules' tiles. How the system is doing is the Super Admin's business only.
 */
function StaffDashboard() {
  const { user } = useAuth();
  const { data: boot } = useBootstrap();
  const parts = useModuleDashboards(boot);
  const widgets = panelWidgets(boot);
  const superAdmin = (boot?.user.roles ?? user?.roles ?? []).includes('super_admin');

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">{formatToday()}</p>
        <h1 className="text-[2rem] font-semibold leading-tight">
          {greeting(boot?.user.name ?? user?.name ?? '')}
        </h1>
      </header>

      <SetupGuideCard />

      <WaitingForYou items={parts.waiting} loading={parts.loading} />
      <TodaysNumbers items={parts.numbers} />
      <QuickActions boot={boot} />

      {widgets.length ? (
        <section aria-label="Today" data-accent-cards className="gap-4 lg:columns-2">
          {widgets.map(([id, w]) => (
            <Widget key={id} id={id} w={w} />
          ))}
        </section>
      ) : null}

      {boot && !widgets.length && !parts.loading && !parts.numbers.length ? (
        <EmptyState icon={<Blocks />} title="This board fills up as modules come on">
          {hasPermission(boot.permissions, CORE_PERMISSIONS.moduleManage)
            ? 'Attendance, fees and notices each bring their own tiles. Turn them on in Modules.'
            : 'Attendance, fees and notices each bring their own tiles.'}
        </EmptyState>
      ) : null}

      {superAdmin ? <SystemSection boot={boot} /> : null}
    </div>
  );
}

/** The Super Admin's own part: which modules are on, who changed what, is the system up. */
function SystemSection({ boot }: { boot: Bootstrap | undefined }) {
  const optional = boot?.modules.filter((m) => !m.key.startsWith('core.')) ?? [];
  const on = optional.filter((m) => m.enabled);
  const moduleName = (k: string) => boot?.modules.find((m) => m.key === k)?.name ?? k;
  return (
    <section aria-labelledby="system-heading" className="flex flex-col gap-3">
      <h2 id="system-heading" className="text-lg font-semibold">
        System
      </h2>
      <div data-accent-cards className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {hasPermission(boot?.permissions, CORE_PERMISSIONS.auditRead) ? (
          <ActivityTile moduleName={moduleName} />
        ) : null}
        <div className="flex flex-col gap-4">
          <ReadyTile />
          {hasPermission(boot?.permissions, CORE_PERMISSIONS.moduleRead) ? (
            <Tile
              title="Modules"
              icon={<Blocks />}
              action={
                <Link
                  to="/modules"
                  className="-my-3 flex min-h-11 items-center gap-1 text-xs text-muted hover:text-text"
                >
                  Manage <ArrowUpRight className="size-3" aria-hidden />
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
                <p className="text-sm">
                  <span className="font-medium tabular">{on.length}</span> of{' '}
                  <span className="tabular">{optional.length}</span> optional modules on
                </p>
              </div>
            </Tile>
          ) : null}
        </div>
      </div>
    </section>
  );
}
