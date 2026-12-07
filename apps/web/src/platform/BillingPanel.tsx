import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Archive, ArchiveRestore, Package, Pencil, Plus, Puzzle } from 'lucide-react';
import {
  GST_STATES,
  MONTH_NAMES,
  formatPaise,
  paiseToInput,
  parseRupees,
  type BillingKind,
  type BillingProduct,
  type Invoice,
  type PlatformSchool,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  RequestIdChip,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { InvoiceDetailsCard } from './InvoiceDetailsCard';
import { InvoicePage, InvoicesCard } from './InvoicesCard';
import {
  useArchiveProduct,
  useCatalogue,
  usePlan,
  useRemovePlan,
  useSavePlan,
  useSaveProduct,
} from './api';

/**
 * Platform billing (ADR-026), slice 1: EakPustak's packages and paid add-ons, priced per student
 * per academic year before GST, and the plan each school is on. A school keeps its own copy of
 * each price; changing the catalogue changes only new plans.
 */

type Module = { key: string; name: string };

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Can't reach the server. Check your connection.";
const fieldError = (err: unknown, path: string) =>
  err instanceof ApiError
    ? (err.problem.errors as Array<{ path: string; message: string }> | undefined)?.find(
        (e) => e.path === path,
      )?.message
    : undefined;
const KIND_LABEL: Record<BillingKind, string> = { package: 'Package', addon: 'Add-on' };

function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      <p>{message(error)}</p>
      {error instanceof ApiError && error.requestId ? <RequestIdChip id={error.requestId} /> : null}
    </div>
  );
}

const moduleNames = (keys: string[], modules: Module[]) =>
  keys.map((k) => modules.find((m) => m.key === k)?.name ?? k).join(', ');

/* ── Catalogue tab ─────────────────────────────────────────────────────────────────────── */

export function BillingCatalogue() {
  const q = useCatalogue();
  const archive = useArchiveProduct();
  const [editing, setEditing] = useState<{ kind: BillingKind; product: BillingProduct | null }>();
  const [invoice, setInvoice] = useState<Invoice | null>(null);

  const table = (kind: BillingKind, rows: BillingProduct[], modules: Module[]) =>
    rows.length === 0 ? (
      <EmptyState
        icon={kind === 'package' ? <Package /> : <Puzzle />}
        title={kind === 'package' ? 'No packages yet' : 'No add-ons yet'}
      >
        {kind === 'package'
          ? 'A package is the set of modules a school buys, with one price per student.'
          : 'An add-on is a paid module a school can take on top of its package.'}
      </EmptyState>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">{KIND_LABEL[kind]}</th>
              <th className="px-3 py-2.5 font-medium">Modules</th>
              <th className="px-3 py-2.5 text-right font-medium">Per student / year</th>
              <th className="px-3 py-2.5 text-right font-medium">Schools</th>
              <th className="px-4 py-2.5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3">
                  <p className="flex items-center gap-2 font-medium">
                    {p.name}
                    {p.status === 'archived' ? <Badge tone="neutral">Archived</Badge> : null}
                  </p>
                  {p.description ? <p className="text-xs text-muted">{p.description}</p> : null}
                </td>
                <td className="px-3 py-3 text-muted">{moduleNames(p.modules, modules)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{formatPaise(p.pricePaise)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{p.schools}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${p.name}`}
                      onClick={() => setEditing({ kind, product: p })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={p.status === 'active' ? `Archive ${p.name}` : `Restore ${p.name}`}
                      loading={archive.isPending && archive.variables?.id === p.id}
                      onClick={() =>
                        archive.mutate(
                          { id: p.id, status: p.status === 'active' ? 'archived' : 'active' },
                          {
                            onSuccess: () =>
                              toast.success(
                                p.status === 'active'
                                  ? `${p.name} archived: schools on it keep it`
                                  : `${p.name} is offered again`,
                              ),
                            onError: (e) => toast.error(message(e)),
                          },
                        )
                      }
                    >
                      {p.status === 'active' ? (
                        <Archive aria-hidden />
                      ) : (
                        <ArchiveRestore aria-hidden />
                      )}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  if (invoice) return <InvoicePage invoice={invoice} onBack={() => setInvoice(null)} />;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Billing</h1>
          <p className="text-sm text-muted">
            Prices are per student per academic year, before GST. Core modules are always included.
            Put a school on a plan from its row on Schools.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEditing({ kind: 'addon', product: null })}>
            <Plus aria-hidden /> Add-on
          </Button>
          <Button variant="primary" onClick={() => setEditing({ kind: 'package', product: null })}>
            <Plus aria-hidden /> Package
          </Button>
        </div>
      </div>
      {q.isPending ? (
        <Skeleton className="h-64" />
      ) : q.isError ? (
        <ErrorState detail={message(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <InvoiceDetailsCard />
          <InvoicesCard onOpen={setInvoice} />
          <Card className="p-0">
            <h2 className="border-b border-border px-4 py-3 font-medium">Packages</h2>
            {table(
              'package',
              q.data.data.filter((p) => p.kind === 'package'),
              q.data.modules,
            )}
          </Card>
          <Card className="p-0">
            <h2 className="border-b border-border px-4 py-3 font-medium">Add-ons</h2>
            {table(
              'addon',
              q.data.data.filter((p) => p.kind === 'addon'),
              q.data.modules,
            )}
          </Card>
          <ProductDialog
            target={editing}
            modules={q.data.modules}
            onClose={() => setEditing(undefined)}
          />
        </>
      )}
    </section>
  );
}

function ProductDialog({
  target,
  modules,
  onClose,
}: {
  target?: { kind: BillingKind; product: BillingProduct | null };
  modules: Module[];
  onClose: () => void;
}) {
  const save = useSaveProduct();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [price, setPrice] = useState('');
  const [priceError, setPriceError] = useState<string>();
  useEffect(() => {
    if (!target) return;
    const p = target.product;
    setName(p?.name ?? '');
    setDescription(p?.description ?? '');
    setPicked(p?.modules ?? []);
    setPrice(p ? paiseToInput(p.pricePaise) : '');
    setPriceError(undefined);
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  if (!target) return null;
  const { kind, product } = target;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const pricePaise = parseRupees(price);
    if (pricePaise === null) {
      setPriceError('Enter rupees, like 120 or 99.50');
      return;
    }
    setPriceError(undefined);
    save.mutate(
      { id: product?.id, kind, name, description, modules: picked, pricePaise },
      {
        onSuccess: () => {
          toast.success(product ? `${name} saved` : `${name} added`);
          onClose();
        },
      },
    );
  };
  const formError =
    save.error && !['name', 'modules', 'pricePaise'].some((k) => fieldError(save.error, k))
      ? save.error
      : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${product ? 'Edit' : 'New'} ${kind === 'package' ? 'package' : 'add-on'}`}
        description={
          product && product.schools > 0
            ? `${product.schools} school${product.schools === 1 ? ' is' : 's are'} on it. A new price reaches only new plans; module changes reach every school on it.`
            : 'Price per student per academic year, before GST.'
        }
        className="max-w-xl"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="billing-product" loading={save.isPending}>
              Save
            </Button>
          </>
        }
      >
        <form id="billing-product" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" error={fieldError(save.error, 'name')}>
            {(p) => (
              <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Field label="Description" hint="Optional, up to 300 characters">
            {(p) => (
              <Input {...p} value={description} onChange={(e) => setDescription(e.target.value)} />
            )}
          </Field>
          <Field
            label="Price per student per year (₹, before GST)"
            error={priceError ?? fieldError(save.error, 'pricePaise')}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="max-w-48 tabular-nums"
              />
            )}
          </Field>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Modules</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {modules.map((m) => (
                <label key={m.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={picked.includes(m.key)}
                    onChange={(e) =>
                      setPicked((x) =>
                        e.target.checked ? [...x, m.key] : x.filter((y) => y !== m.key),
                      )
                    }
                  />
                  {m.name}
                </label>
              ))}
            </div>
            {fieldError(save.error, 'modules') ? (
              <p role="alert" className="mt-2 text-sm text-danger">
                {fieldError(save.error, 'modules')}
              </p>
            ) : null}
          </fieldset>
          <Problem error={formError} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── A school's plan ───────────────────────────────────────────────────────────────────── */

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function SchoolPlanDialog({
  school,
  onClose,
}: {
  school: PlatformSchool | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      {school ? (
        <DialogContent
          title={`Billing plan: ${school.name}`}
          description="Prices are the school's own, per student per academic year, before GST."
          className="max-w-2xl"
        >
          <PlanForm school={school} onClose={onClose} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function PlanForm({ school, onClose }: { school: PlatformSchool; onClose: () => void }) {
  const cat = useCatalogue();
  const q = usePlan(school.id);
  const save = useSavePlan(school.id);
  const remove = useRemovePlan(school.id);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const [packageId, setPackageId] = useState('');
  const [packagePrice, setPackagePrice] = useState('');
  /** Picked add-ons → the price typed for each. */
  const [addons, setAddons] = useState<Record<string, string>>({});
  const [free, setFree] = useState<string[]>([]);
  const [startsOn, setStartsOn] = useState(today());
  const [countMonth, setCountMonth] = useState(0);
  const [countDay, setCountDay] = useState(0);
  const [note, setNote] = useState('');
  const [billName, setBillName] = useState(school.name);
  const [billAddress, setBillAddress] = useState('');
  const [billState, setBillState] = useState('');
  const [billGstin, setBillGstin] = useState('');
  const [local, setLocal] = useState<Record<string, string>>({});

  const plan = q.data?.plan;
  const products = useMemo(() => cat.data?.data ?? [], [cat.data]);
  const ready = q.isSuccess && cat.isSuccess;
  useEffect(() => {
    if (!ready) return;
    if (plan) {
      setPackageId(plan.package.id);
      setPackagePrice(paiseToInput(plan.package.pricePaise));
      setAddons(Object.fromEntries(plan.addons.map((a) => [a.id, paiseToInput(a.pricePaise)])));
      setFree(plan.freeModules);
      setStartsOn(plan.billingStartsOn);
      setCountMonth(plan.countMonth);
      setCountDay(plan.countDay);
      setNote(plan.note ?? '');
      if (plan.billTo) {
        setBillName(plan.billTo.name);
        setBillAddress(plan.billTo.address);
        setBillState(plan.billTo.stateCode);
        setBillGstin(plan.billTo.gstin ?? '');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const pkg = products.find((p) => p.id === packageId);
  // Archived ones show only while this school already has them.
  const offered = (kind: BillingKind) =>
    products.filter(
      (p) =>
        p.kind === kind &&
        (p.status === 'active' ||
          (kind === 'package'
            ? plan?.package.id === p.id
            : plan?.addons.some((a) => a.id === p.id))),
    );
  const ownPrice = (id: string) =>
    plan?.package.id === id
      ? plan.package.pricePaise
      : (plan?.addons.find((a) => a.id === id)?.pricePaise ??
        products.find((p) => p.id === id)?.pricePaise ??
        0);

  const inPlan = useMemo(
    () =>
      new Set([
        ...(pkg?.modules ?? []),
        ...Object.keys(addons).flatMap((id) => products.find((p) => p.id === id)?.modules ?? []),
      ]),
    [pkg, addons, products],
  );
  const perStudent =
    (parseRupees(packagePrice) ?? 0) +
    Object.values(addons).reduce((s, v) => s + (parseRupees(v) ?? 0), 0);

  if (!ready)
    return q.isError || cat.isError ? (
      <ErrorState
        detail={message(q.error ?? cat.error)}
        onRetry={() => void Promise.all([q.refetch(), cat.refetch()])}
      />
    ) : (
      <Skeleton className="h-72" />
    );
  if (!offered('package').length && !plan)
    return (
      <EmptyState icon={<Package />} title="No packages to offer">
        Add a package on the Billing tab first.
      </EmptyState>
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const packagePricePaise = parseRupees(packagePrice);
    if (!packageId) errs.packageId = 'Choose a package';
    if (packagePricePaise === null) errs.packagePricePaise = 'Enter rupees, like 120';
    const picked = Object.entries(addons).map(([productId, v]) => ({
      productId,
      pricePaise: parseRupees(v),
    }));
    if (picked.some((a) => a.pricePaise === null)) errs.addons = 'Enter a price for each add-on';
    if (!countMonth || !countDay) errs.countDay = 'Choose the day students are counted';
    if (!billState) errs['billTo.stateCode'] = 'Choose the school’s state';
    setLocal(errs);
    if (Object.keys(errs).length) return;
    save.mutate(
      {
        packageId,
        packagePricePaise: packagePricePaise!,
        addons: picked.map((a) => ({ productId: a.productId, pricePaise: a.pricePaise! })),
        // Modules now in the package or an add-on don't need to be free as well.
        freeModules: free.filter((k) => !inPlan.has(k)),
        billingStartsOn: startsOn,
        countMonth,
        countDay,
        note,
        billTo: { name: billName, address: billAddress, stateCode: billState, gstin: billGstin },
      },
      {
        onSuccess: () => {
          toast.success(`${school.name}'s plan is saved`);
          onClose();
        },
      },
    );
  };
  const err = (path: string) => local[path] ?? fieldError(save.error, path);
  const addonError =
    local.addons ??
    Object.keys(addons)
      .map((_, i) => fieldError(save.error, `addons.${i}.productId`))
      .find(Boolean);
  const known = [
    'packageId',
    'packagePricePaise',
    'freeModules',
    'countDay',
    'billingStartsOn',
    'billTo.name',
    'billTo.address',
    'billTo.stateCode',
    'billTo.gstin',
    ...Object.keys(addons).map((_, i) => `addons.${i}.productId`),
  ];
  const formError = save.error && !known.some((k) => fieldError(save.error, k)) ? save.error : null;
  const modules = cat.data.modules;
  const students = q.data.students;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label="Package" error={err('packageId')}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={packageId}
              onChange={(e) => {
                setPackageId(e.target.value);
                setPackagePrice(e.target.value ? paiseToInput(ownPrice(e.target.value)) : '');
              }}
            >
              <option value="">Choose…</option>
              {offered('package').map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} — {formatPaise(o.pricePaise)}
                  {o.status === 'archived' ? ' (archived)' : ''}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="School's price (₹)"
          error={err('packagePricePaise')}
          hint={
            plan &&
            plan.package.id === packageId &&
            plan.package.cataloguePricePaise !== plan.package.pricePaise
              ? `Catalogue: ${formatPaise(plan.package.cataloguePricePaise)}`
              : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              className="tabular-nums"
              value={packagePrice}
              disabled={!packageId}
              onChange={(e) => setPackagePrice(e.target.value)}
            />
          )}
        </Field>
      </div>
      {pkg ? (
        <p className="-mt-3 text-sm text-muted">Includes {moduleNames(pkg.modules, modules)}.</p>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Add-ons</legend>
        {offered('addon').length === 0 ? (
          <p className="text-sm text-muted">No add-ons in the catalogue.</p>
        ) : (
          offered('addon').map((a) => {
            const on = a.id in addons;
            const covered = !!pkg && a.modules.every((m) => pkg.modules.includes(m));
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-3">
                <label className="flex min-w-56 flex-1 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={on}
                    disabled={covered && !on}
                    onChange={(e) =>
                      setAddons((x) => {
                        const next = { ...x };
                        if (e.target.checked) next[a.id] = paiseToInput(ownPrice(a.id));
                        else delete next[a.id];
                        return next;
                      })
                    }
                  />
                  <span>
                    {a.name}
                    <span className="text-muted">
                      {' '}
                      · {covered ? 'in the package' : moduleNames(a.modules, modules)}
                    </span>
                  </span>
                </label>
                {on ? (
                  <Input
                    aria-label={`${a.name} price for this school (₹)`}
                    inputMode="decimal"
                    className="w-32 tabular-nums"
                    value={addons[a.id]}
                    onChange={(e) => setAddons((x) => ({ ...x, [a.id]: e.target.value }))}
                  />
                ) : null}
              </div>
            );
          })
        )}
        {addonError ? (
          <p role="alert" className="text-sm text-danger">
            {addonError}
          </p>
        ) : null}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-medium">Free for this school</legend>
        <p className="mb-2 text-sm text-muted">Modules the school gets at no charge.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {modules
            .filter((m) => !inPlan.has(m.key))
            .map((m) => (
              <label key={m.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-accent)]"
                  checked={free.includes(m.key)}
                  onChange={(e) =>
                    setFree((x) =>
                      e.target.checked ? [...x, m.key] : x.filter((y) => y !== m.key),
                    )
                  }
                />
                {m.name}
              </label>
            ))}
        </div>
        {err('freeModules') ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {err('freeModules')}
          </p>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Billing starts on" error={err('billingStartsOn')}>
          {(p) => (
            <Input
              {...p}
              type="date"
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
            />
          )}
        </Field>
        <Field label="Students counted on (day)" error={err('countDay')}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={countDay || ''}
              onChange={(e) => setCountDay(Number(e.target.value))}
            >
              <option value="">Day…</option>
              {Array.from({ length: countMonth ? MONTH_DAYS[countMonth - 1]! : 31 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Month">
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={countMonth || ''}
              onChange={(e) => {
                const m = Number(e.target.value);
                setCountMonth(m);
                if (m && countDay > MONTH_DAYS[m - 1]!) setCountDay(MONTH_DAYS[m - 1]!);
              }}
            >
              <option value="">Month…</option>
              {MONTH_NAMES.map((n, i) => (
                <option key={n} value={i + 1}>
                  {n}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-sm font-medium">Bill to</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Billing name" error={err('billTo.name')}>
            {(p) => <Input {...p} value={billName} onChange={(e) => setBillName(e.target.value)} />}
          </Field>
          <Field
            label="GSTIN"
            hint="Only if the school is GST-registered"
            error={err('billTo.gstin')}
          >
            {(p) => (
              <Input
                {...p}
                className="font-mono uppercase"
                maxLength={15}
                value={billGstin}
                onChange={(e) => setBillGstin(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
          <Field label="Address" error={err('billTo.address')}>
            {(p) => (
              <Input {...p} value={billAddress} onChange={(e) => setBillAddress(e.target.value)} />
            )}
          </Field>
          <Field label="State" hint="Decides CGST + SGST or IGST" error={err('billTo.stateCode')}>
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={billState}
                onChange={(e) => setBillState(e.target.value)}
              >
                <option value="">Choose…</option>
                {Object.entries(GST_STATES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </fieldset>
      <Field label="Note" hint="Optional: what was agreed, for the next operator">
        {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>

      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-[var(--radius-input)] border border-border bg-surface-2 px-4 py-3 text-sm">
        <span>
          <span className="font-medium tabular-nums">{formatPaise(perStudent)}</span> per student
          per year, before GST
        </span>
        <span className="text-muted">
          ≈ {formatPaise(perStudent * students)} at today's {students} student
          {students === 1 ? '' : 's'}
        </span>
      </div>

      <Problem error={formError ?? remove.error} />

      <div className="flex flex-wrap justify-between gap-2">
        {plan ? (
          confirmRemove ? (
            <div className="flex items-center gap-2">
              <span className="text-sm">Take {school.name} off billing?</span>
              <Button
                variant="destructive"
                size="sm"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(undefined, {
                    onSuccess: () => {
                      toast.success(`${school.name} has no plan now`);
                      onClose();
                    },
                  })
                }
              >
                Remove plan
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmRemove(true)}>
              Remove plan
            </Button>
          )
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={save.isPending}>
            Save plan
          </Button>
        </div>
      </div>
    </form>
  );
}
