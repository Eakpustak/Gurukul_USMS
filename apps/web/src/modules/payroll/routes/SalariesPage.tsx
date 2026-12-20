import { Banknote, History, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  formatPaise,
  todayIst,
  type PayHead,
  type PaySalaries,
  type PayStatutory,
  type PayTemplate,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
  PageHeader,
  Select,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { usePayrollActions, useSalaries, useSalaryHistory, useSetup } from '../api';
import { fieldErrors } from '../errors';
import { LinesEditor, linesOf, textOf, type LineText } from './LinesEditor';
import { PayrollTabs } from './PayrollTabs';
import { Shell } from './Shell';

type Row = PaySalaries['data'][number];

const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Staff in use with the salary in effect for a month (payroll slice 1). */
export default function SalariesPage() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const salaries = useSalaries(month);
  const setup = useSetup();
  const [editing, setEditing] = useState<Row | null>(null);
  const [history, setHistory] = useState<Row | null>(null);
  const d = salaries.data;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Payroll"
        actions={
          <label className="flex items-center gap-2 text-sm">
            In effect for
            <Input
              type="month"
              className="w-40 touch:w-52"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </label>
        }
      >
        {d
          ? `${d.totals.withSalary} of ${d.totals.staff} staff with a salary · gross ${formatPaise(d.totals.grossPaise)} · net ${formatPaise(d.totals.netPaise)} a month`
          : 'Staff salaries.'}
      </PageHeader>
      <PayrollTabs />
      {salaries.isError ? (
        <ErrorState detail={salaries.error.message} onRetry={() => void salaries.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : !d.data.length ? (
        <EmptyState icon={<Banknote aria-hidden />} title="No staff in use">
          Add staff in Staff first.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Staff</th>
                  <th className="px-4 py-2 font-medium">Salary from</th>
                  <th className="px-4 py-2 text-right font-medium">Gross</th>
                  <th className="px-4 py-2 text-right font-medium">Deductions</th>
                  <th className="px-4 py-2 text-right font-medium">Net</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {d.data.map((r) => (
                  <tr key={r.staff.id} className="border-b border-border/70 last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-medium">{r.staff.name}</div>
                      <div className="text-xs text-muted">
                        {[r.staff.designation, r.staff.employeeCode].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td data-label="Salary from" className="px-4 py-2">
                      {r.salary ? (
                        <>
                          {monthLabel(r.salary.fromMonth)}
                          {r.salary.template ? (
                            <div className="text-xs text-muted">{r.salary.template.name}</div>
                          ) : null}
                        </>
                      ) : (
                        <Badge tone="warning">No salary</Badge>
                      )}
                    </td>
                    <td data-label="Gross" className="px-4 py-2 text-right tabular-nums">
                      {r.salary ? formatPaise(r.salary.grossPaise) : '—'}
                    </td>
                    <td data-label="Deductions" className="px-4 py-2 text-right tabular-nums">
                      {r.salary ? formatPaise(r.salary.deductionsPaise) : '—'}
                    </td>
                    <td data-label="Net" className="px-4 py-2 text-right font-medium tabular-nums">
                      {r.salary ? formatPaise(r.salary.netPaise) : '—'}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {d.canManage ? (
                          <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                            {r.salary ? <Pencil aria-hidden /> : <Plus aria-hidden />}
                            {r.salary ? 'Change' : 'Set salary'}
                          </Button>
                        ) : null}
                        {r.salary ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Salary history of ${r.staff.name}`}
                            onClick={() => setHistory(r)}
                          >
                            <History aria-hidden />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
      {editing && setup.data ? (
        <SalaryDialog
          row={editing}
          month={month}
          heads={setup.data.heads}
          statutory={setup.data.statutory}
          templates={setup.data.templates.filter((t) => t.active)}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {history ? <HistoryDialog row={history} onClose={() => setHistory(null)} /> : null}
    </div>
  );
}

/**
 * Set a salary from a month. The same month as the salary shown corrects it; a later month
 * starts a new one and keeps the old as history (payroll.md §13 (5)).
 */
function SalaryDialog({
  row,
  month,
  heads,
  statutory,
  templates,
  onClose,
}: {
  row: Row;
  month: string;
  heads: PayHead[];
  statutory: PayStatutory;
  templates: PayTemplate[];
  onClose: () => void;
}) {
  const { addSalary, updateSalary } = usePayrollActions();
  const s = row.salary;
  const [fromMonth, setFromMonth] = useState(s?.fromMonth ?? month);
  const [templateId, setTemplateId] = useState(s?.template?.id ?? '');
  const [text, setText] = useState<LineText>(s ? textOf(s.lines) : {});
  const [note, setNote] = useState(s?.note ?? '');
  const [flags, setFlags] = useState({ pf: s?.pf ?? true, esi: s?.esi ?? true, pt: s?.pt ?? true });
  const [error, setError] = useState<string | null>(null);
  const correcting = !!s && fromMonth === s.fromMonth;
  const m = correcting ? updateSalary : addSalary;
  const errs = fieldErrors(m.error);
  const pick = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) setText(textOf(t.lines));
  };
  const submit = () => {
    const { lines, error: bad } = linesOf(heads, text);
    if (bad) return setError(bad);
    setError(null);
    const body = { templateId: templateId || null, note: note || null, lines, ...flags };
    const done = () => {
      toast.success(`${row.staff.name}: salary saved`);
      onClose();
    };
    if (correcting) updateSalary.mutate({ id: s.id, body }, { onSuccess: done });
    else addSalary.mutate({ ...body, staffId: row.staff.id, fromMonth }, { onSuccess: done });
  };
  const apiError =
    m.error instanceof ApiError && !Object.keys(errs).length ? m.error.message : null;
  return (
    <Shell
      wide
      title={`Salary · ${row.staff.name}`}
      description={
        s
          ? correcting
            ? `Corrects the salary from ${monthLabel(s.fromMonth)}.`
            : `A new salary from ${monthLabel(fromMonth)}; the one from ${monthLabel(s.fromMonth)} stays for earlier months.`
          : 'Start from a template or type each amount.'
      }
      onClose={onClose}
      onSubmit={submit}
      busy={m.isPending}
      submit="Save salary"
      error={error ?? errs.lines ?? apiError}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From month" error={errs.fromMonth}>
          {(p) => (
            <Input
              {...p}
              type="month"
              value={fromMonth}
              onChange={(e) => setFromMonth(e.target.value)}
            />
          )}
        </Field>
        <Field label="Template" hint="Fills the amounts; change any">
          {(p) => (
            <Select {...p} value={templateId} onChange={(e) => pick(e.target.value)}>
              <option value="">None</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <LinesEditor
        heads={heads}
        value={text}
        onChange={setText}
        statutory={statutory}
        flags={flags}
      />
      {(['pf', 'esi', 'pt'] as const).some((k) => statutory[k].on) ? (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <legend className="mb-1 text-muted">Applies to this person</legend>
          {(
            [
              ['pf', 'PF'],
              ['esi', 'ESI'],
              ['pt', 'Professional Tax'],
            ] as const
          )
            .filter(([k]) => statutory[k].on)
            .map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={flags[k]}
                  onChange={(e) => setFlags({ ...flags, [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
        </fieldset>
      ) : null}
      <Field label="Note" hint="Optional, e.g. Annual increment" error={errs.note}>
        {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </Shell>
  );
}

function HistoryDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const h = useSalaryHistory(row.staff.id);
  return (
    <Shell
      title={`Salary history · ${row.staff.name}`}
      onClose={onClose}
      onSubmit={onClose}
      busy={false}
      submit="Done"
    >
      {h.isError ? (
        <ErrorState detail={h.error.message} onRetry={() => void h.refetch()} />
      ) : !h.data ? (
        <Skeleton className="h-24" aria-busy />
      ) : (
        <ul className="flex flex-col divide-y divide-border text-sm">
          {h.data.data.map((s) => (
            <li key={s.id} className="flex items-baseline justify-between gap-3 py-2">
              <div>
                <div className="font-medium">From {monthLabel(s.fromMonth)}</div>
                <div className="text-xs text-muted">
                  {[s.template?.name, s.note, s.updatedBy && `by ${s.updatedBy}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div>{formatPaise(s.netPaise)} net</div>
                <div className="text-xs text-muted">{formatPaise(s.grossPaise)} gross</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
