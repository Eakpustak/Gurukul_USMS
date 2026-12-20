import { Link } from '@tanstack/react-router';
import { Archive, ArchiveRestore, CalendarClock, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FEE_FREQUENCIES,
  FEE_FREQUENCY_LABEL,
  FEE_PERIODS_PER_YEAR,
  FEES_PERMISSIONS,
  formatPaise,
  paiseToInput,
  parseRupees,
  yearlyPaise,
  type FeeClass,
  type FeeFrequency,
  type FeeHead,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  Switch,
  toast,
  Select,
  FormActions,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import {
  useCreateFeeHead,
  useDeleteFeeHead,
  useFeeHeads,
  useFeeStructure,
  useSaveClassFees,
  useUpdateFeeHead,
} from '../api';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const CLASSES_PAGE: string = '/classes';
const YEARS_PAGE: string = '/settings';
const INSTALLMENTS_PAGE: string = '/fees/installments';
const CONCESSIONS_PAGE: string = '/fees/concessions';

/** Short "per …" for amounts in the grid and editor. */
const PER: Record<FeeFrequency, string> = {
  once: 'once',
  annual: 'a year',
  half_yearly: 'a half-year',
  quarterly: 'a quarter',
  monthly: 'a month',
};

const fieldErrors = (err: unknown): Record<string, string> => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [String(e.path ?? '').replace(/^\/?(body\.)?/, ''), e.message]),
  );
};

export default function FeeStructurePage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const heads = useFeeHeads();
  const q = useFeeStructure(yearId);
  const canWrite = useCan(FEES_PERMISSIONS.structureWrite);
  const canConcessions = useCan(FEES_PERMISSIONS.concessionRead);
  const [editingHead, setEditingHead] = useState<FeeHead | 'new' | null>(null);
  const [deleting, setDeleting] = useState<FeeHead | null>(null);
  const [editingClass, setEditingClass] = useState<FeeClass | null>(null);
  const update = useUpdateFeeHead();

  const s = q.data;
  const allHeads = useMemo(() => heads.data?.data ?? [], [heads.data]);
  const loading = heads.isLoading || q.isLoading;
  const error = heads.error ?? q.error;

  const toggleArchive = (h: FeeHead) =>
    update.mutate(
      { id: h.id, body: { active: !h.active } },
      {
        onSuccess: () => toast.success(h.active ? `${h.name} archived` : `${h.name} restored`),
        onError: (err) => toast.error(`${h.name} wasn't changed`, { description: err.message }),
      },
    );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Fee structure</h1>
          <p className="text-muted">
            What the school charges for, and how much each class pays per charge in an academic
            year. Due dates are set under Installments; collecting fees comes next.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {s && s.years.length > 1 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Academic year</span>
              <Select
                value={s.year?.id ?? ''}
                onChange={(e) => setYearId(e.target.value)}
                className="h-9 min-w-36"
              >
                {s.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to={INSTALLMENTS_PAGE}>
              <CalendarClock /> Installments
            </Link>
          </Button>
          {canConcessions ? (
            <Button asChild variant="outline" size="sm">
              <Link to={CONCESSIONS_PAGE}>Concessions</Link>
            </Button>
          ) : null}
        </div>
      </header>

      {loading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          detail={error.message}
          requestId={error instanceof ApiError ? error.requestId : undefined}
          onRetry={() => {
            void heads.refetch();
            void q.refetch();
          }}
        />
      ) : s ? (
        <>
          {/* ---------------------------------------------------- heads */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div>
                <h2 className="text-lg font-semibold">Fee heads</h2>
                <p className="text-sm text-muted">
                  Tuition, transport, exam… Each says how often it's charged.
                </p>
              </div>
              {canWrite && allHeads.length ? (
                <Button variant="outline" onClick={() => setEditingHead('new')}>
                  <Plus /> Add fee head
                </Button>
              ) : null}
            </div>
            {allHeads.length === 0 ? (
              <EmptyState
                icon={<Wallet />}
                title="No fee heads yet"
                action={
                  canWrite ? (
                    <Button variant="primary" onClick={() => setEditingHead('new')}>
                      <Plus /> Add the first fee head
                    </Button>
                  ) : undefined
                }
              >
                {canWrite
                  ? 'Start with what every child pays, like tuition, then add the rest.'
                  : "The accountant hasn't added fee heads yet."}
              </EmptyState>
            ) : (
              <TableScroll>
                <table className="table-cards w-full text-left text-sm">
                  <caption className="sr-only">Fee heads</caption>
                  <thead>
                    <tr className="border-b border-border text-xs text-muted">
                      <th className="h-10 px-4 font-medium">Head</th>
                      <th className="h-10 px-4 font-medium">How often</th>
                      <th className="h-10 px-4 text-right font-medium">Classes</th>
                      {canWrite ? (
                        <th className="h-10 w-32 px-4">
                          <span className="sr-only">Actions</span>
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {allHeads.map((h) => (
                      <tr
                        key={h.id}
                        className={cn(
                          'border-b border-border/70 last:border-0',
                          !h.active && 'text-muted',
                        )}
                      >
                        <td className="h-12 px-4">
                          <span className="font-medium">{h.name}</span>
                          {h.refundable ? (
                            <Badge tone="info" className="ml-2">
                              Refundable
                            </Badge>
                          ) : null}
                          {h.source !== 'structure' ? (
                            <Badge tone="info" className="ml-2">
                              {h.source === 'hostel' ? 'By Hostel' : 'By Transport'}
                            </Badge>
                          ) : null}
                          {!h.active ? (
                            <Badge tone="outline" className="ml-2">
                              Archived
                            </Badge>
                          ) : null}
                        </td>
                        <td data-label="How often" className="px-4">
                          {FEE_FREQUENCY_LABEL[h.frequency]}
                        </td>
                        <td data-label="Classes" className="px-4 text-right tabular">
                          {h.source !== 'structure' ? (
                            <span className="text-muted">
                              {h.source === 'hostel' ? 'Boarders' : 'Riders'}
                            </span>
                          ) : (
                            h.classCount
                          )}
                        </td>
                        {canWrite ? (
                          <td className="whitespace-nowrap px-2 text-right">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Edit ${h.name}`}
                              onClick={() => setEditingHead(h)}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={h.active ? `Archive ${h.name}` : `Restore ${h.name}`}
                              disabled={update.isPending}
                              onClick={() => toggleArchive(h)}
                            >
                              {h.active ? <Archive /> : <ArchiveRestore />}
                            </Button>
                            {h.classCount === 0 ? (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Delete ${h.name}`}
                                className="hover:text-danger"
                                onClick={() => setDeleting(h)}
                              >
                                <Trash2 />
                              </Button>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Card>

          {/* ---------------------------------------------------- classes */}
          <Card className="overflow-hidden">
            <div className="border-b border-border p-4">
              <h2 className="text-lg font-semibold">
                Class fees{s.year ? ` · ${s.year.label}` : ''}
              </h2>
              <p className="text-sm text-muted">
                Amount per charge. The yearly total counts monthly heads 12 times, quarterly 4,
                half-yearly 2.
              </p>
            </div>
            {!s.year ? (
              <EmptyState
                icon={<Wallet />}
                title="No academic year yet"
                action={
                  <Button asChild variant="outline">
                    <Link to={YEARS_PAGE}>Open settings</Link>
                  </Button>
                }
              >
                Add the academic year in Settings, then its classes.
              </EmptyState>
            ) : s.classes.length === 0 ? (
              <EmptyState
                icon={<Wallet />}
                title={`No classes in ${s.year.label}`}
                action={
                  <Button asChild variant="outline">
                    <Link to={CLASSES_PAGE}>Open classes</Link>
                  </Button>
                }
              >
                Fees are set per class, so the year's classes need to exist first.
              </EmptyState>
            ) : s.heads.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted">
                Add a fee head above, then set each class's amounts here.
              </p>
            ) : (
              <TableScroll>
                <table className="table-cards w-full text-left text-sm">
                  <caption className="sr-only">Class fees for {s.year.label}</caption>
                  <thead>
                    <tr className="border-b border-border text-xs text-muted">
                      <th className="sticky left-0 h-10 bg-surface-1 px-4 font-medium">Class</th>
                      {s.heads.map((h) => (
                        <th
                          key={h.id}
                          className="h-10 whitespace-nowrap px-4 text-right font-medium"
                        >
                          {h.name}
                          <span className="block font-normal">{PER[h.frequency]}</span>
                        </th>
                      ))}
                      <th className="h-10 whitespace-nowrap px-4 text-right font-medium">
                        Per year
                      </th>
                      {s.canManage ? (
                        <th className="h-10 w-12 px-2">
                          <span className="sr-only">Actions</span>
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {s.classes.map((c) => {
                      const amount = new Map(c.items.map((i) => [i.headId, i.amountPaise]));
                      return (
                        <tr key={c.classId} className="border-b border-border/70 last:border-0">
                          <td className="sticky left-0 h-12 whitespace-nowrap bg-surface-1 px-4 font-medium">
                            {c.label}
                          </td>
                          {s.heads.map((h) => {
                            const a = amount.get(h.id);
                            return (
                              <td
                                data-label={h.name}
                                key={h.id}
                                className={cn(
                                  'whitespace-nowrap px-4 text-right tabular',
                                  a === undefined && 'text-muted',
                                )}
                              >
                                {a === undefined ? '—' : formatPaise(a)}
                              </td>
                            );
                          })}
                          <td
                            data-label="Per year"
                            className="whitespace-nowrap px-4 text-right font-medium tabular"
                          >
                            {c.items.length ? (
                              formatPaise(c.yearlyPaise)
                            ) : (
                              <span className="font-normal text-muted">Not set</span>
                            )}
                          </td>
                          {s.canManage ? (
                            <td className="px-2 text-right">
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Set fees for ${c.label}`}
                                onClick={() => setEditingClass(c)}
                              >
                                <Pencil />
                              </Button>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Card>

          <ClassFeesDialog
            cls={editingClass}
            classes={s.classes}
            heads={s.heads}
            onClose={() => setEditingClass(null)}
          />
        </>
      ) : null}

      <HeadDialog head={editingHead} onClose={() => setEditingHead(null)} />
      <DeleteHeadDialog head={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/* ---------------------------------------------------------------- head editor */

function HeadDialog({ head, onClose }: { head: FeeHead | 'new' | null; onClose: () => void }) {
  const existing = head && head !== 'new' ? head : null;
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<FeeFrequency>('monthly');
  const [refundable, setRefundable] = useState(false);
  const [byTransport, setByTransport] = useState(false);
  const [byHostel, setByHostel] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreateFeeHead();
  const update = useUpdateFeeHead();

  useEffect(() => {
    if (!head) return;
    setName(existing?.name ?? '');
    setFrequency(existing?.frequency ?? 'monthly');
    setRefundable(existing?.refundable ?? false);
    setByTransport(existing?.source === 'transport');
    setByHostel(existing?.source === 'hostel');
    setErrors({});
    setFormError(null);
  }, [head, existing]);

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setErrors({ name: 'At least 2 characters' });
    const body = {
      name,
      frequency: byTransport || byHostel ? ('monthly' as const) : frequency,
      refundable,
      source: byTransport
        ? ('transport' as const)
        : byHostel
          ? ('hostel' as const)
          : ('structure' as const),
    };
    const done = (h: FeeHead) => {
      toast.success(`${h.name} saved`);
      onClose();
    };
    if (existing) update.mutate({ id: existing.id, body }, { onSuccess: done, onError: fail });
    else create.mutate(body, { onSuccess: done, onError: fail });
  };

  return (
    <Dialog open={head !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent title={existing ? `Edit ${existing.name}` : 'Add a fee head'}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                value={name}
                maxLength={60}
                placeholder="e.g. Tuition fee"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="How often"
            hint={
              existing?.classCount
                ? `Changes the yearly total of the ${existing.classCount} class${existing.classCount === 1 ? '' : 'es'} that charge it.`
                : undefined
            }
            error={errors.frequency}
          >
            {(p) => (
              <Select
                {...p}
                value={byTransport || byHostel ? 'monthly' : frequency}
                disabled={byTransport || byHostel}
                onChange={(e) => setFrequency(e.target.value as FeeFrequency)}
              >
                {FEE_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {FEE_FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <label className="flex items-start justify-between gap-4 rounded-[var(--radius-input)] border border-border p-3">
            <span className="flex flex-col">
              <span className="text-sm font-medium">Charged by Transport</span>
              <span className="text-xs text-muted">
                Each bus rider pays their stop or route fare for the months they ride, with each
                installment. Monthly, not in class structures; one such head.
              </span>
              {errors.source ? (
                <span role="alert" className="text-xs text-danger">
                  {errors.source}
                </span>
              ) : null}
            </span>
            <Switch
              checked={byTransport}
              onCheckedChange={(v: boolean) => {
                setByTransport(v);
                if (v) setByHostel(false);
              }}
              aria-label="Charged by Transport"
            />
          </label>
          <label className="flex items-start justify-between gap-4 rounded-[var(--radius-input)] border border-border p-3">
            <span className="flex flex-col">
              <span className="text-sm font-medium">Charged by Hostel</span>
              <span className="text-xs text-muted">
                Each boarder pays their room type&apos;s monthly fee for the months they stay, with
                each installment. Monthly, not in class structures; one such head.
              </span>
            </span>
            <Switch
              checked={byHostel}
              onCheckedChange={(v: boolean) => {
                setByHostel(v);
                if (v) setByTransport(false);
              }}
              aria-label="Charged by Hostel"
            />
          </label>
          <label className="flex items-start justify-between gap-4 rounded-[var(--radius-input)] border border-border p-3">
            <span className="flex flex-col">
              <span className="text-sm font-medium">Refundable</span>
              <span className="text-xs text-muted">
                Given back when the child leaves, like caution money.
              </span>
            </span>
            <Switch checked={refundable} onCheckedChange={setRefundable} aria-label="Refundable" />
          </label>
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
              {existing ? 'Save fee head' : 'Add fee head'}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteHeadDialog({ head, onClose }: { head: FeeHead | null; onClose: () => void }) {
  const remove = useDeleteFeeHead();
  return (
    <Dialog open={head !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={head ? `Delete ${head.name}?` : 'Delete fee head?'}
        description="No class charges it. This is recorded in the audit log."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                head &&
                remove.mutate(head.id, {
                  onSuccess: () => {
                    toast.success(`${head.name} deleted`);
                    onClose();
                  },
                  onError: (err) =>
                    toast.error(`${head.name} wasn't deleted`, { description: err.message }),
                })
              }
            >
              Delete fee head
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

/* ---------------------------------------------------------------- class editor */

function ClassFeesDialog({
  cls,
  classes,
  heads,
  onClose,
}: {
  cls: FeeClass | null;
  classes: FeeClass[];
  heads: FeeHead[];
  onClose: () => void;
}) {
  /** Rupee text per head id, as typed. */
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSaveClassFees();

  const fill = (items: FeeClass['items']) =>
    setValues(Object.fromEntries(items.map((i) => [i.headId, paiseToInput(i.amountPaise)])));

  useEffect(() => {
    if (!cls) return;
    fill(cls.items);
    setErrors({});
    setFormError(null);
  }, [cls]);

  // Archived heads show only where this class already charges them.
  const onClass = new Set(cls?.items.map((i) => i.headId));
  const rows = heads.filter((h) => h.active || onClass.has(h.id));
  const others = classes.filter((c) => c.classId !== cls?.classId && c.items.length);

  const parsed = rows.map((h) => {
    const text = (values[h.id] ?? '').trim();
    return { head: h, text, paise: text ? parseRupees(text) : null };
  });
  const items = parsed
    .filter((p) => p.paise !== null && p.paise > 0)
    .map((p) => ({ headId: p.head.id, amountPaise: p.paise! }));
  const total = yearlyPaise(items, heads);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!cls) return;
    const bad = Object.fromEntries(
      parsed
        .filter((p) => p.text && (p.paise === null || p.paise < 0))
        .map((p) => [p.head.id, 'Enter rupees, like 1500 or 1500.50']),
    );
    if (Object.keys(bad).length) return setErrors(bad);
    setErrors({});
    save.mutate(
      { classId: cls.classId, body: { items } },
      {
        onSuccess: (r) => {
          toast.success(`Fees for ${r.label} saved`, {
            description: r.items.length ? `${formatPaise(r.yearlyPaise)} a year` : 'No fees set',
          });
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          const byHead = Object.fromEntries(
            Object.entries(fe).flatMap(([path, msg]) => {
              const m = /^items\.(\d+)/.exec(path);
              const id = m ? items[Number(m[1])]?.headId : undefined;
              return id ? [[id, msg]] : [];
            }),
          );
          setErrors(byHead);
          setFormError(Object.keys(byHead).length ? null : err.message);
        },
      },
    );
  };

  return (
    <Dialog open={cls !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent title={cls ? `Fees for ${cls.label}` : 'Class fees'}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {others.length ? (
            <Field
              label="Copy from another class"
              hint="Fills the amounts below; nothing is saved yet."
            >
              {(p) => (
                <Select
                  {...p}
                  value=""
                  onChange={(e) => {
                    const from = others.find((c) => c.classId === e.target.value);
                    if (from) fill(from.items.filter((i) => rows.some((h) => h.id === i.headId)));
                  }}
                >
                  <option value="">Choose a class…</option>
                  {others.map((c) => (
                    <option key={c.classId} value={c.classId}>
                      {c.label} · {formatPaise(c.yearlyPaise)} a year
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}

          <p className="text-sm text-muted">Leave a head empty if this class doesn't pay it.</p>
          {parsed.map(({ head: h, paise }) => (
            <Field
              key={h.id}
              label={`${h.name}${h.active ? '' : ' (archived)'}`}
              hint={
                paise && FEE_PERIODS_PER_YEAR[h.frequency] > 1
                  ? `${formatPaise(paise)} ${PER[h.frequency]} = ${formatPaise(paise * FEE_PERIODS_PER_YEAR[h.frequency])} a year`
                  : `Charged ${PER[h.frequency]}`
              }
              error={errors[h.id]}
            >
              {(p) => (
                <div className="relative">
                  <span
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                    aria-hidden
                  >
                    ₹
                  </span>
                  <Input
                    {...p}
                    inputMode="decimal"
                    autoComplete="off"
                    className="pl-7 text-right tabular"
                    placeholder="0"
                    value={values[h.id] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [h.id]: e.target.value }))}
                  />
                </div>
              )}
            </Field>
          ))}

          <div
            className="flex items-baseline justify-between border-t border-border pt-3"
            aria-live="polite"
          >
            <span className="text-sm text-muted">Per year</span>
            <span className="text-lg font-semibold tabular">{formatPaise(total)}</span>
          </div>

          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save fees
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
