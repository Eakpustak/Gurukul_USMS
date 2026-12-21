import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Lock, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CORE_PERMISSIONS,
  MODULE_GROUPS,
  type ModuleGroup,
  type ModuleSummary,
} from '@usms/shared';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Switch,
  toast,
  useKept,
} from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { bootstrapKey, useCan } from '../../lib/bootstrap';
import { iconFor } from '../../lib/icons';
import { useModules } from '../../lib/queries';

const GROUP_LABEL: Record<ModuleGroup, string> = {
  core: 'Core',
  lifecycle: 'Student lifecycle',
  academics: 'Academics',
  money: 'Money',
  people: 'People',
  comms: 'Communication',
  campus: 'Campus',
  engagement: 'Engagement',
  insight: 'Insights',
  tools: 'Tools',
};

type Filter = 'all' | 'on' | 'off';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function impactText(m: ModuleSummary) {
  const parts = [
    m.impact.routes && plural(m.impact.routes, 'page'),
    m.impact.widgets && plural(m.impact.widgets, 'dashboard tile'),
    m.impact.permissions && plural(m.impact.permissions, 'permission'),
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing visible';
}

export function ModulesPage() {
  const qc = useQueryClient();
  const modules = useModules();
  const canManage = useCan(CORE_PERMISSIONS.moduleManage);
  const canFlags = useCan(CORE_PERMISSIONS.flagManage);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [confirmOff, setConfirmOff] = useState<ModuleSummary | null>(null);
  const asked = useKept(confirmOff);
  // A phone shows the groups folded: forty cards open were 18 screens long (UX-020).
  const [openGroups, setOpenGroups] = useState<ReadonlySet<ModuleGroup>>(() =>
    typeof matchMedia === 'function' && matchMedia('(max-width: 767px)').matches
      ? new Set()
      : new Set(MODULE_GROUPS),
  );
  const looking = q.trim() !== '' || filter !== 'all';
  const flip = (g: ModuleGroup) =>
    setOpenGroups((s) => {
      const next = new Set(s);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  const nameOf = (k: string) => modules.data?.data.find((m) => m.key === k)?.name ?? k;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['modules'] });
    void qc.invalidateQueries({ queryKey: bootstrapKey });
    void qc.invalidateQueries({ queryKey: ['audit'] });
  };

  const toggle = useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) =>
      unwrap(
        api.PATCH('/api/v1/system/modules/{key}', {
          params: { path: { key: v.key } },
          body: { enabled: v.enabled },
        }),
      ),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['modules'] });
      const prev = qc.getQueryData<{ data: ModuleSummary[] }>(['modules']);
      qc.setQueryData<{ data: ModuleSummary[] }>(['modules'], (old) =>
        old
          ? { data: old.data.map((m) => (m.key === v.key ? { ...m, enabled: v.enabled } : m)) }
          : old,
      );
      return { prev };
    },
    onError: (err, _v, c) => {
      if (c?.prev) qc.setQueryData(['modules'], c.prev);
      if (err instanceof ApiError && err.code === 'DEPENDENCY_ACTIVE') {
        const blockedBy = (err.problem.blockedBy as string[] | undefined) ?? [];
        toast.error(`Turn off ${blockedBy.map(nameOf).join(', ')} first`, {
          description: 'They depend on this module.',
        });
      } else {
        toast.error("That didn't go through", { description: err.message });
      }
    },
    onSuccess: (res, v) => {
      const name = res.module.name;
      if (v.enabled) {
        toast.success(`${name} is on`, {
          description: res.enabledDependencies.length
            ? `Also turned on: ${res.enabledDependencies.map(nameOf).join(', ')}`
            : undefined,
        });
      } else {
        toast(`${name} is off`, {
          description: 'Data is kept.',
          action: { label: 'Undo', onClick: () => toggle.mutate({ key: v.key, enabled: true }) },
        });
      }
    },
    onSettled: refresh,
  });

  const flag = useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) =>
      unwrap(
        api.PATCH('/api/v1/system/flags/{key}', {
          params: { path: { key: v.key } },
          body: { enabled: v.enabled },
        }),
      ),
    onSuccess: (_r, v) => toast.success(v.enabled ? 'Feature turned on' : 'Feature turned off'),
    onError: (err) => toast.error("That didn't go through", { description: err.message }),
    onSettled: refresh,
  });

  const groups = useMemo(() => {
    const list = (modules.data?.data ?? []).filter((m) => {
      if (filter === 'on' && !m.enabled) return false;
      if (filter === 'off' && m.enabled) return false;
      const s = q.trim().toLowerCase();
      return (
        !s ||
        m.name.toLowerCase().includes(s) ||
        m.description.toLowerCase().includes(s) ||
        m.key.includes(s)
      );
    });
    return (
      MODULE_GROUPS.map((g) => ({ g, items: list.filter((m) => m.group === g) }))
        .filter((x) => x.items.length)
        // Optional modules first; core sits at the bottom — it's always on and rarely the reason you're here.
        .sort((a, b) => (a.g === 'core' ? 1 : 0) - (b.g === 'core' ? 1 : 0))
    );
  }, [modules.data, filter, q]);

  const onSwitch = (m: ModuleSummary, next: boolean) => {
    if (!next) setConfirmOff(m);
    else toggle.mutate({ key: m.key, enabled: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Modules</h1>
          <p className="text-muted">
            Switch features on when the school is ready for them. Turning one off hides it for
            everyone; its data stays.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a module"
              aria-label="Find a module"
              className="pl-9 sm:w-56"
            />
          </div>
          <div
            role="radiogroup"
            aria-label="Show"
            className="inline-flex rounded-full border border-border bg-surface-2 p-0.5"
          >
            {(['all', 'on', 'off'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  'h-9 rounded-full px-4 text-sm capitalize text-muted transition-colors',
                  filter === f ? 'bg-surface-1 text-text shadow-card' : 'hover:text-text',
                )}
              >
                {f === 'all' ? 'All' : f === 'on' ? 'On' : 'Off'}
              </button>
            ))}
          </div>
        </div>
      </header>

      {modules.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : modules.error ? (
        <ErrorState
          detail={modules.error.message}
          requestId={modules.error instanceof ApiError ? modules.error.requestId : undefined}
          onRetry={() => void modules.refetch()}
        />
      ) : groups.length === 0 ? (
        <EmptyState icon={<Search />} title="No modules match">
          Try a different word, or show all modules.
        </EmptyState>
      ) : (
        groups.map(({ g, items }) => {
          const open = looking || openGroups.has(g);
          const on = items.filter((m) => m.enabled).length;
          return (
            <section key={g} aria-labelledby={`grp-${g}`} className="flex flex-col gap-3">
              <h2 id={`grp-${g}`} className="font-sans text-sm font-medium text-muted">
                {looking ? (
                  GROUP_LABEL[g]
                ) : (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`grp-${g}-list`}
                    onClick={() => flip(g)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-input)] text-left hover:text-text md:min-h-8"
                  >
                    <ChevronDown
                      className={cn('size-4 shrink-0 transition-transform', !open && '-rotate-90')}
                      aria-hidden
                    />
                    <span className="flex-1">{GROUP_LABEL[g]}</span>
                    <span className="font-normal tabular">
                      {on} of {items.length} on
                    </span>
                  </button>
                )}
              </h2>
              {open ? (
                <div id={`grp-${g}-list`} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((m) => (
                    <ModuleCard
                      key={m.key}
                      m={m}
                      nameOf={nameOf}
                      canManage={canManage}
                      canFlags={canFlags}
                      pending={toggle.isPending && toggle.variables?.key === m.key}
                      onSwitch={(v) => onSwitch(m, v)}
                      onFlag={(key, enabled) => flag.mutate({ key, enabled })}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })
      )}

      <Dialog open={confirmOff !== null} onOpenChange={(o) => !o && setConfirmOff(null)}>
        {asked ? (
          <DialogContent
            title={`Turn off ${asked.name}?`}
            description={`This hides ${impactText(asked)} for everyone. Nothing is deleted, and turning it back on restores everything.`}
            footer={
              <>
                <Button variant="ghost" onClick={() => setConfirmOff(null)}>
                  Keep it on
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    toggle.mutate({ key: asked.key, enabled: false });
                    setConfirmOff(null);
                  }}
                >
                  Turn off
                </Button>
              </>
            }
          >
            {asked.dependents.length ? (
              <p className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm">
                {asked.dependents.map(nameOf).join(', ')}{' '}
                {asked.dependents.length === 1 ? 'depends' : 'depend'} on this. Turn{' '}
                {asked.dependents.length === 1 ? 'it' : 'them'} off first.
              </p>
            ) : null}
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

function ModuleCard({
  m,
  nameOf,
  canManage,
  canFlags,
  pending,
  onSwitch,
  onFlag,
}: {
  m: ModuleSummary;
  nameOf: (k: string) => string;
  canManage: boolean;
  canFlags: boolean;
  pending: boolean;
  onSwitch: (v: boolean) => void;
  onFlag: (key: string, enabled: boolean) => void;
}) {
  const Icon = iconFor(m.icon);
  const [flagsOpen, setFlagsOpen] = useState(false);
  // Folded: a core module is used by a dozen others, which made its card several phone screens.
  const [usersOpen, setUsersOpen] = useState(false);
  const lit = m.enabled && !m.locked;
  const switchId = `mod-${m.key}`;

  return (
    <article
      className={cn(
        'relative flex min-w-0 flex-col gap-4 rounded-[var(--radius-card)] border bg-surface-1 p-5 shadow-card transition-colors duration-200',
        lit ? 'border-border-strong' : 'border-border',
      )}
    >
      <div className="relative flex items-start gap-3">
        <div
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-lg border transition-colors',
            lit ? 'border-transparent bg-text text-bg' : 'border-border bg-surface-2 text-muted',
          )}
        >
          <Icon className="size-5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[1.071rem] font-semibold">
            <label htmlFor={switchId}>{m.name}</label>
          </h3>
          <p className="font-mono text-[0.786rem] text-muted">
            {m.key} · v{m.version}
          </p>
        </div>
        {m.locked ? (
          <Badge tone="outline" title="Core modules are always on">
            <Lock /> Always on
          </Badge>
        ) : (
          <Switch
            id={switchId}
            checked={m.enabled}
            disabled={!canManage || pending}
            onCheckedChange={onSwitch}
            aria-label={`${m.name}: ${m.enabled ? 'on' : 'off'}`}
          />
        )}
      </div>

      <p className="relative text-sm text-muted">{m.description}</p>

      {m.dependsOn.length || m.dependents.length ? (
        <div className="relative flex flex-wrap gap-1.5 text-xs">
          {m.dependsOn.map((d) => (
            <Badge key={d} tone="neutral">
              Needs {nameOf(d)}
            </Badge>
          ))}
          {m.dependents.length ? (
            <button
              type="button"
              onClick={() => setUsersOpen((v) => !v)}
              aria-expanded={usersOpen}
              className="inline-flex min-h-6 items-center gap-1 rounded-full px-1 text-muted hover:text-text touch:min-h-11"
            >
              Used by {plural(m.dependents.length, 'module')}
              <ChevronDown
                className={cn('size-3.5 transition-transform', usersOpen && 'rotate-180')}
              />
            </button>
          ) : null}
          {usersOpen
            ? m.dependents.map((d) => (
                <Badge key={d} tone="info">
                  Used by {nameOf(d)}
                </Badge>
              ))
            : null}
        </div>
      ) : null}

      {m.flags.length ? (
        <div className="relative mt-auto border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setFlagsOpen((v) => !v)}
            aria-expanded={flagsOpen}
            className="flex min-h-6 w-full items-center justify-between text-sm text-muted hover:text-text touch:min-h-11"
          >
            {plural(m.flags.length, 'feature')} inside
            <ChevronDown className={cn('size-4 transition-transform', flagsOpen && 'rotate-180')} />
          </button>
          {flagsOpen ? (
            <ul className="mt-3 flex flex-col gap-3">
              {m.flags.map((f) => (
                <li key={f.key} className="flex items-center justify-between gap-3">
                  <label htmlFor={`flag-${f.key}`} className="text-sm">
                    {f.description}
                  </label>
                  <Switch
                    id={`flag-${f.key}`}
                    checked={f.enabled}
                    disabled={!canFlags || !m.enabled}
                    onCheckedChange={(v) => onFlag(f.key, v)}
                  />
                </li>
              ))}
              {!m.enabled ? (
                <li className="text-xs text-muted">Turn the module on to change its features.</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
