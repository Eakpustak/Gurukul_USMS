import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  formatPaise,
  type PayHead,
  type PayHeadCalc,
  type PayHeadKind,
  type PayTemplate,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { usePayrollActions, useSetup } from '../api';
import { fieldErrors } from '../errors';
import { LinesEditor, linesOf, textOf, type LineText } from './LinesEditor';
import { PayrollTabs } from './PayrollTabs';
import { Shell } from './Shell';
import { StatutoryCard } from './StatutoryCard';

const showValue = (l: PayTemplate['lines'][number]) =>
  l.percentBp != null ? `${l.percentBp / 100} %` : formatPaise(l.amountPaise ?? 0);

/** Pay heads and salary templates (payroll slice 1). */
export default function SetupPage() {
  const setup = useSetup();
  const [head, setHead] = useState<PayHead | 'new' | null>(null);
  const [tpl, setTpl] = useState<PayTemplate | 'new' | null>(null);
  const d = setup.data;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Payroll</h1>
        <p className="text-sm text-muted">
          Pay heads make up a salary; a template is a salary pattern for a kind of post.
        </p>
      </header>
      <PayrollTabs />
      {setup.isError ? (
        <ErrorState detail={setup.error.message} onRetry={() => void setup.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Pay heads</h2>
              {d.canManage ? (
                <Button size="sm" variant="primary" onClick={() => setHead('new')}>
                  <Plus aria-hidden /> Head
                </Button>
              ) : null}
            </div>
            <ul className="flex flex-col divide-y divide-border text-sm">
              {d.heads.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{h.name}</span>
                    <Badge tone={h.kind === 'earning' ? 'success' : 'outline'}>
                      {h.kind === 'earning' ? 'Earning' : 'Deduction'}
                    </Badge>
                    <span className="text-muted">
                      {h.calc === 'fixed' ? 'Fixed amount' : '% of Basic'}
                    </span>
                    {!h.active ? <Badge tone="outline">Not used</Badge> : null}
                  </div>
                  {d.canManage && !h.isBasic ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Change ${h.name}`}
                      onClick={() => setHead(h)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Salary templates</h2>
              {d.canManage ? (
                <Button size="sm" variant="primary" onClick={() => setTpl('new')}>
                  <Plus aria-hidden /> Template
                </Button>
              ) : null}
            </div>
            {!d.templates.length ? (
              <p className="text-sm text-muted">
                No templates yet. Make one per kind of post, e.g. PGT, TGT, PRT, Office staff.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border text-sm">
                {d.templates.map((t) => (
                  <li key={t.id} className="flex items-start justify-between gap-2 py-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{t.name}</span>
                        {!t.active ? <Badge tone="outline">Not used</Badge> : null}
                      </div>
                      <div className="text-xs text-muted">
                        {t.lines.map((l) => `${l.name} ${showValue(l)}`).join(' · ')}
                      </div>
                      <div className="text-xs text-muted tabular-nums">
                        {formatPaise(t.grossPaise)} gross · {formatPaise(t.netPaise)} net
                      </div>
                    </div>
                    {d.canManage ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Change ${t.name}`}
                        onClick={() => setTpl(t)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <StatutoryCard
            key={JSON.stringify(d.statutory)}
            value={d.statutory}
            heads={d.heads}
            canManage={d.canManage}
          />
        </div>
      )}
      {head ? (
        <HeadDialog head={head === 'new' ? null : head} onClose={() => setHead(null)} />
      ) : null}
      {tpl && d ? (
        <TemplateDialog
          template={tpl === 'new' ? null : tpl}
          heads={d.heads}
          onClose={() => setTpl(null)}
        />
      ) : null}
    </div>
  );
}

function HeadDialog({ head, onClose }: { head: PayHead | null; onClose: () => void }) {
  const { addHead, updateHead } = usePayrollActions();
  const m = head ? updateHead : addHead;
  const errs = fieldErrors(m.error);
  const [name, setName] = useState(head?.name ?? '');
  const [kind, setKind] = useState<PayHeadKind>(head?.kind ?? 'earning');
  const [calc, setCalc] = useState<PayHeadCalc>(head?.calc ?? 'fixed');
  const [active, setActive] = useState(head?.active ?? true);
  const locked = !!head?.used;
  const submit = () => {
    const body = { name, kind, calc, active };
    const done = () => {
      toast.success('Pay head saved');
      onClose();
    };
    if (head) updateHead.mutate({ id: head.id, body }, { onSuccess: done });
    else addHead.mutate(body, { onSuccess: done });
  };
  return (
    <Shell
      title={head ? `Change ${head.name}` : 'New pay head'}
      description={
        locked ? 'Used in a salary or template: only the name and use can change.' : undefined
      }
      onClose={onClose}
      onSubmit={submit}
      busy={m.isPending}
      submit="Save"
      error={m.error && !Object.keys(errs).length ? (m.error as Error).message : null}
    >
      <Field label="Name" hint="e.g. DA, HRA, Transport, Staff welfare" error={errs.name}>
        {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" error={errs.kind}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              disabled={locked}
              value={kind}
              onChange={(e) => setKind(e.target.value as PayHeadKind)}
            >
              <option value="earning">Earning</option>
              <option value="deduction">Deduction</option>
            </select>
          )}
        </Field>
        <Field label="Worked out as" error={errs.calc}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              disabled={locked}
              value={calc}
              onChange={(e) => setCalc(e.target.value as PayHeadCalc)}
            >
              <option value="fixed">A fixed amount</option>
              <option value="percent">A % of Basic</option>
            </select>
          )}
        </Field>
      </div>
      {head ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          In use (new salaries can have it)
        </label>
      ) : null}
    </Shell>
  );
}

function TemplateDialog({
  template,
  heads,
  onClose,
}: {
  template: PayTemplate | null;
  heads: PayHead[];
  onClose: () => void;
}) {
  const { addTemplate, updateTemplate } = usePayrollActions();
  const m = template ? updateTemplate : addTemplate;
  const errs = fieldErrors(m.error);
  const [name, setName] = useState(template?.name ?? '');
  const [active, setActive] = useState(template?.active ?? true);
  const [text, setText] = useState<LineText>(template ? textOf(template.lines) : {});
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const { lines, error: bad } = linesOf(heads, text);
    if (bad) return setError(bad);
    setError(null);
    const body = { name, active, lines };
    const done = () => {
      toast.success('Template saved');
      onClose();
    };
    if (template) updateTemplate.mutate({ id: template.id, body }, { onSuccess: done });
    else addTemplate.mutate(body, { onSuccess: done });
  };
  return (
    <Shell
      wide
      title={template ? `Change ${template.name}` : 'New salary template'}
      description="Salaries already set from it keep their amounts."
      onClose={onClose}
      onSubmit={submit}
      busy={m.isPending}
      submit="Save template"
      error={error ?? errs.lines ?? null}
    >
      <Field label="Name" hint="e.g. TGT, PRT, Office staff" error={errs.name}>
        {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <LinesEditor heads={heads} value={text} onChange={setText} />
      {template ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          In use
        </label>
      ) : null}
    </Shell>
  );
}
