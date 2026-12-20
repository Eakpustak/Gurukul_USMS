import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Crown, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CORE_PERMISSIONS, SCOPES, type Role, type Scope } from '@usms/shared';
import { Badge, Button, Card, cn, EmptyState, ErrorState, Skeleton, toast, Select } from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { bootstrapKey, useBootstrap, useCan } from '../../lib/bootstrap';
import { usePermissions, useRoles } from '../../lib/queries';

const SCOPE_LABEL: Record<Scope, string> = {
  all: 'Everyone',
  'own-class': 'Own classes',
  'own-children': 'Own children',
  'own-record': 'Only self',
};

type Draft = Map<string, Scope>;
const toDraft = (r: Role): Draft => new Map(r.grants.map((g) => [g.permission, g.scope]));
const sameDraft = (a: Draft, b: Draft) =>
  a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

export function RolesPage() {
  const roles = useRoles();
  const perms = usePermissions();
  const { data: boot } = useBootstrap();
  const canManage = useCan(CORE_PERMISSIONS.roleManage);
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = roles.data?.data.find((r) => r.id === selectedId) ?? roles.data?.data[0] ?? null;
  const [draft, setDraft] = useState<Draft>(new Map());

  useEffect(() => {
    if (selected) setDraft(toDraft(selected));
  }, [selected]);

  const dirty = selected ? !sameDraft(draft, toDraft(selected)) : false;
  const changes = useMemo(() => {
    if (!selected) return 0;
    const orig = toDraft(selected);
    const keys = new Set([...orig.keys(), ...draft.keys()]);
    return [...keys].filter((k) => orig.get(k) !== draft.get(k)).length;
  }, [draft, selected]);

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/api/v1/roles/{id}/permissions', {
          params: { path: { id: selected!.id } },
          body: { grants: [...draft].map(([permission, scope]) => ({ permission, scope })) },
        }),
      ),
    onSuccess: (r) => {
      toast.success(`${r.name} permissions saved`, {
        description: 'Applies on their next click — no sign-out needed.',
      });
      void qc.invalidateQueries({ queryKey: ['roles'] });
      void qc.invalidateQueries({ queryKey: bootstrapKey });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: (err) => toast.error("Permissions weren't saved", { description: err.message }),
  });

  const moduleName = (k: string) => boot?.modules.find((m) => m.key === k)?.name ?? k;
  const permList = perms.data?.data;
  const grouped = useMemo(() => {
    const map = new Map<string, NonNullable<typeof permList>>();
    for (const p of permList ?? []) map.set(p.moduleKey, [...(map.get(p.moduleKey) ?? []), p]);
    return [...map];
  }, [permList]);

  const loading = roles.isLoading || perms.isLoading;
  const error = roles.error ?? perms.error;

  return (
    <div className="flex flex-col gap-6 pb-24">
      <header className="flex max-w-2xl flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Roles</h1>
        <p className="text-muted">
          What each role can do. Changes apply immediately to everyone with that role.
        </p>
      </header>

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : error ? (
        <ErrorState
          detail={error.message}
          requestId={error instanceof ApiError ? error.requestId : undefined}
          onRetry={() => {
            void roles.refetch();
            void perms.refetch();
          }}
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[300px_1fr]">
          <nav
            aria-label="Roles"
            className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"
          >
            {roles.data?.data.map((r) => {
              const active = r.id === selected?.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'flex min-w-[200px] items-center gap-3 rounded-[var(--radius-card)] border p-3 text-left transition-colors lg:min-w-0',
                    active
                      ? 'border-brand/50 bg-brand/10'
                      : 'border-border bg-surface-1 hover:bg-surface-2',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-lg',
                      active ? 'bg-brand text-on-brand' : 'bg-surface-3 text-muted',
                    )}
                  >
                    {r.allPermissions ? (
                      <Crown className="size-4" />
                    ) : (
                      <ShieldCheck className="size-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <Users className="size-3" aria-hidden />
                      <span className="tabular">{r.userCount}</span>{' '}
                      {r.userCount === 1 ? 'person' : 'people'}
                      {' · '}
                      <span className="tabular">
                        {r.allPermissions ? 'all' : r.grants.length}
                      </span>{' '}
                      {!r.allPermissions && r.grants.length === 1 ? 'permission' : 'permissions'}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          {selected ? (
            <Card className="flex flex-col">
              <div className="flex flex-col gap-1 border-b border-border p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold">{selected.name}</h2>
                  {selected.isSystem ? <Badge tone="outline">Built-in</Badge> : null}
                </div>
                <p className="text-sm text-muted">{selected.description}</p>
              </div>

              {selected.allPermissions ? (
                <EmptyState icon={<Crown />} title="Has every permission">
                  Including ones that future modules add. This role can't be edited, so the school
                  can never lock itself out.
                </EmptyState>
              ) : grouped.length === 0 ? (
                <EmptyState title="No permissions to grant yet">
                  Turn on modules and their permissions show up here.
                </EmptyState>
              ) : (
                <div className="divide-y divide-border">
                  {grouped.map(([mod, list]) => (
                    <fieldset key={mod} className="flex flex-col gap-1 p-5">
                      <legend className="mb-2 text-sm font-medium text-muted">
                        {moduleName(mod)}
                      </legend>
                      {list.map((p) => {
                        const scope = draft.get(p.key);
                        const checked = scope !== undefined;
                        const id = `perm-${p.key}`;
                        return (
                          <div
                            key={p.key}
                            className="flex flex-col gap-2 rounded-[var(--radius-input)] px-2 py-2 hover:bg-surface-2 sm:flex-row sm:items-center"
                          >
                            <input
                              id={id}
                              type="checkbox"
                              checked={checked}
                              disabled={!canManage}
                              onChange={(e) => {
                                const next = new Map(draft);
                                if (e.target.checked) next.set(p.key, 'all');
                                else next.delete(p.key);
                                setDraft(next);
                              }}
                              className="peer size-5 shrink-0 accent-[var(--brand)]"
                            />
                            <label htmlFor={id} className="flex min-w-0 flex-1 flex-col sm:ml-1">
                              <span className="text-sm">{p.description}</span>
                              <span className="font-mono text-[0.786rem] text-muted">{p.key}</span>
                            </label>
                            {checked ? (
                              <Select
                                aria-label={`Scope for ${p.description}`}
                                value={scope}
                                disabled={!canManage}
                                onChange={(e) =>
                                  setDraft(new Map(draft).set(p.key, e.target.value as Scope))
                                }
                                className="h-9 rounded-[var(--radius-input)] border border-border bg-surface-3 px-2 text-sm"
                              >
                                {SCOPES.map((s) => (
                                  <option key={s} value={s}>
                                    {SCOPE_LABEL[s]}
                                  </option>
                                ))}
                              </Select>
                            ) : null}
                          </div>
                        );
                      })}
                    </fieldset>
                  ))}
                </div>
              )}
            </Card>
          ) : null}
        </div>
      )}

      {dirty ? (
        <div
          className="fixed inset-x-0 bottom-0 z-40 flex justify-center p-4"
          role="region"
          aria-label="Unsaved changes"
        >
          <div className="flex w-full max-w-xl items-center gap-3 rounded-full border border-border bg-glass py-2 pl-5 pr-2 shadow-card backdrop-blur-xl animate-rise">
            <p className="flex-1 text-sm">
              <span className="tabular">{changes}</span> unsaved{' '}
              {changes === 1 ? 'change' : 'changes'} to {selected?.name}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => selected && setDraft(toDraft(selected))}
            >
              Discard
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              Save changes
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
