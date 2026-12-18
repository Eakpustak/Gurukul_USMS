import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { formatPaise, parseRupees, type PayHead, type PayStatutory } from '@usms/shared';
import { Button, Card, Field, Input, toast } from '@usms/ui';
import { usePayrollActions } from '../api';
import { fieldErrors } from '../errors';

const pct = (bp: number) => String(bp / 100);
const rs = (p: number | null) => (p == null ? '' : String(p / 100));
const toBp = (s: string) => {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s.trim());
  const bp = m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
  return bp != null && bp <= 10_000 ? bp : null;
};

/** PF, ESI and Professional Tax for the school (payroll slice 2, payroll.md §13 (2), (7)–(10)). */
export function StatutoryCard({
  value,
  heads,
  canManage,
}: {
  value: PayStatutory;
  heads: PayHead[];
  canManage: boolean;
}) {
  const { saveStatutory } = usePayrollActions();
  const errs = fieldErrors(saveStatutory.error);
  const [f, setF] = useState(() => ({
    pfOn: value.pf.on,
    pfEmployee: pct(value.pf.employeeBp),
    pfEmployer: pct(value.pf.employerBp),
    pfCeiling: rs(value.pf.ceilingPaise),
    pfHeads: value.pf.headIds,
    esiOn: value.esi.on,
    esiEmployee: pct(value.esi.employeeBp),
    esiEmployer: pct(value.esi.employerBp),
    esiCeiling: rs(value.esi.ceilingPaise),
    ptOn: value.pt.on,
    slabs: value.pt.slabs.map((x) => ({ from: rs(x.fromPaise), amount: rs(x.amountPaise) })),
  }));
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const earnings = heads.filter((h) => h.kind === 'earning');

  const save = () => {
    const bp = (s: string, what: string) => {
      const v = toBp(s);
      if (v == null) throw new Error(`${what}: enter a % between 0 and 100`);
      return v;
    };
    const money = (s: string, what: string) => {
      const v = parseRupees(s);
      if (v == null) throw new Error(`${what}: enter an amount in ₹`);
      return v;
    };
    try {
      const body: PayStatutory = {
        pf: {
          on: f.pfOn,
          employeeBp: bp(f.pfEmployee, 'PF employee share'),
          employerBp: bp(f.pfEmployer, 'PF employer share'),
          ceilingPaise: f.pfCeiling.trim() ? money(f.pfCeiling, 'PF wage ceiling') : null,
          headIds: f.pfHeads,
        },
        esi: {
          on: f.esiOn,
          employeeBp: bp(f.esiEmployee, 'ESI employee share'),
          employerBp: bp(f.esiEmployer, 'ESI employer share'),
          ceilingPaise: money(f.esiCeiling, 'ESI gross limit'),
        },
        pt: {
          on: f.ptOn,
          slabs: f.slabs
            .filter((x) => x.from.trim() || x.amount.trim())
            .map((x) => ({
              fromPaise: money(x.from, 'PT slab from'),
              amountPaise: money(x.amount, 'PT slab amount'),
            })),
        },
      };
      setError(null);
      saveStatutory.mutate(body, { onSuccess: () => toast.success('PF, ESI and PT saved') });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const pctBox = (
    k: 'pfEmployee' | 'pfEmployer' | 'esiEmployee' | 'esiEmployer',
    label: string,
  ) => (
    <Field label={label}>
      {(p) => (
        <div className="relative">
          <Input
            {...p}
            inputMode="decimal"
            disabled={!canManage}
            className="pr-7 text-right tabular-nums"
            value={f[k]}
            onChange={(e) => set(k, e.target.value)}
          />
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted">
            %
          </span>
        </div>
      )}
    </Field>
  );
  const rupeeBox = (k: 'pfCeiling' | 'esiCeiling', label: string, hint: string) => (
    <Field label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          inputMode="decimal"
          disabled={!canManage}
          className="text-right tabular-nums"
          value={f[k]}
          onChange={(e) => set(k, e.target.value)}
        />
      )}
    </Field>
  );
  const toggle = (k: 'pfOn' | 'esiOn' | 'ptOn', label: string) => (
    <label className="flex items-center gap-2 font-semibold">
      <input
        type="checkbox"
        disabled={!canManage}
        checked={f[k]}
        onChange={(e) => set(k, e.target.checked)}
      />
      {label}
    </label>
  );

  return (
    <Card className="flex flex-col gap-4 p-4 lg:col-span-2">
      <div>
        <h2 className="font-semibold">PF, ESI and Professional Tax</h2>
        <p className="text-sm text-muted">
          Worked out on each salary and taken off with the other deductions. A salary can leave a
          person out of any of them.
        </p>
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        <section className="flex flex-col gap-3">
          {toggle('pfOn', 'Provident Fund')}
          <div className="grid grid-cols-2 gap-2">
            {pctBox('pfEmployee', 'Staff share')}
            {pctBox('pfEmployer', 'School share')}
          </div>
          {rupeeBox('pfCeiling', 'Wages counted up to (₹)', 'Empty = no limit')}
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1 text-muted">PF wages are</legend>
            {earnings.map((h) => (
              <label key={h.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={f.pfHeads.includes(h.id)}
                  onChange={(e) =>
                    set(
                      'pfHeads',
                      e.target.checked ? [...f.pfHeads, h.id] : f.pfHeads.filter((x) => x !== h.id),
                    )
                  }
                />
                {h.name}
              </label>
            ))}
            {errs['pf.headIds'] ? <span className="text-danger">{errs['pf.headIds']}</span> : null}
          </fieldset>
        </section>
        <section className="flex flex-col gap-3">
          {toggle('esiOn', 'ESI')}
          <div className="grid grid-cols-2 gap-2">
            {pctBox('esiEmployee', 'Staff share')}
            {pctBox('esiEmployer', 'School share')}
          </div>
          {rupeeBox('esiCeiling', 'When gross is up to (₹)', 'Above this, no ESI')}
        </section>
        <section className="flex flex-col gap-3">
          {toggle('ptOn', 'Professional Tax')}
          <p className="text-sm text-muted">Your state’s monthly slabs: gross from ₹ → tax ₹.</p>
          {f.slabs.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input
                aria-label={`Slab ${i + 1} gross from`}
                inputMode="decimal"
                placeholder="Gross from"
                disabled={!canManage}
                value={x.from}
                onChange={(e) =>
                  set(
                    'slabs',
                    f.slabs.map((y, j) => (j === i ? { ...y, from: e.target.value } : y)),
                  )
                }
              />
              <Input
                aria-label={`Slab ${i + 1} tax`}
                inputMode="decimal"
                placeholder="Tax a month"
                disabled={!canManage}
                value={x.amount}
                onChange={(e) =>
                  set(
                    'slabs',
                    f.slabs.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)),
                  )
                }
              />
              {canManage ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove slab ${i + 1}`}
                  onClick={() =>
                    set(
                      'slabs',
                      f.slabs.filter((_, j) => j !== i),
                    )
                  }
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
          {!f.slabs.length ? (
            <p className="text-sm text-muted">
              No slabs yet. Below the first slab no tax is taken, e.g. from {formatPaise(1_500_000)}{' '}
              → {formatPaise(15_000)}.
            </p>
          ) : null}
          {canManage ? (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => set('slabs', [...f.slabs, { from: '', amount: '' }])}
            >
              <Plus aria-hidden /> Slab
            </Button>
          ) : null}
        </section>
      </div>
      {error || (saveStatutory.error && !Object.keys(errs).length) ? (
        <p role="alert" className="text-sm text-danger">
          {error ?? (saveStatutory.error as Error).message}
        </p>
      ) : null}
      {canManage ? (
        <Button
          variant="primary"
          className="self-end"
          loading={saveStatutory.isPending}
          onClick={save}
        >
          Save
        </Button>
      ) : null}
    </Card>
  );
}
