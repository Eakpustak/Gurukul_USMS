import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, FileBarChart } from 'lucide-react';
import { useState } from 'react';
import {
  PAYMENT_MODE_LABEL,
  formatPaise,
  todayIst,
  type CollectionBucket,
  type CollectionReport,
  type DefaultersReport,
} from '@usms/shared';
import { Button, Card, cn, EmptyState, ErrorState, inputClass, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate, formatIst } from '../../../lib/format';
import { useCollectionReport, useDefaulters } from '../api';
import { downloadCsv, rupees } from '../csv';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const PAGE: string = '/fees/reports';

const firstOfMonth = (d: string) => `${d.slice(0, 7)}-01`;

export default function ReportsPage() {
  const search = useSearch({ strict: false }) as { tab?: string };
  const navigate = useNavigate();
  const tab = search.tab === 'defaulters' ? 'defaulters' : 'collection';
  const go = (t: string) =>
    void navigate({
      to: PAGE,
      search: (t === 'collection' ? {} : { tab: t }) as never,
      replace: true,
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Fee reports</h1>
        <p className="max-w-2xl text-muted">
          What was collected and who still owes. Cancelled receipts come off on the day they were
          cancelled, so a past day never changes.
        </p>
      </header>
      <div role="tablist" aria-label="Report" className="flex flex-wrap gap-1.5">
        {(
          [
            ['collection', 'Collection'],
            ['defaulters', 'Defaulters'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => go(key)}
            className={cn(
              'inline-flex h-9 items-center rounded-full border px-3.5 text-sm transition-colors',
              tab === key
                ? 'border-accent bg-accent/10 font-medium'
                : 'border-border text-muted hover:text-text',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'collection' ? <Collection /> : <Defaulters />}
    </div>
  );
}

/* ---------------------------------------------------------------- collection */

function Collection() {
  const today = todayIst();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const q = useCollectionReport(from, to);
  const presets: Array<[string, string, string]> = [
    ['Today', today, today],
    ['This month', firstOfMonth(today), today],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">From</span>
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
            className={cn(inputClass, 'h-9')}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">To</span>
          <input
            type="date"
            value={to}
            min={from}
            max={today}
            onChange={(e) => e.target.value && setTo(e.target.value)}
            className={cn(inputClass, 'h-9')}
          />
        </label>
        {presets.map(([label, f, t]) => (
          <Button
            key={label}
            size="sm"
            variant={from === f && to === t ? 'soft' : 'outline'}
            onClick={() => {
              setFrom(f);
              setTo(t);
            }}
          >
            {label}
          </Button>
        ))}
        {q.data?.entries.length ? (
          <Button size="sm" variant="ghost" onClick={() => collectionCsv(q.data!)}>
            <Download /> CSV
          </Button>
        ) : null}
      </div>

      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : q.data ? (
        q.data.totals.count === 0 && q.data.totals.cancelledCount === 0 ? (
          <Card>
            <EmptyState icon={<FileBarChart />} title="No money moved">
              No receipts were issued or cancelled{' '}
              {from === to ? `on ${formatDate(from)}` : 'in these days'}.
            </EmptyState>
          </Card>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat
                label="Collected"
                value={formatPaise(q.data.totals.paise)}
                hint={`${q.data.totals.count} receipts`}
              />
              <Stat
                label="Cancelled"
                value={formatPaise(q.data.totals.cancelledPaise)}
                hint={`${q.data.totals.cancelledCount} receipts`}
              />
              <Stat label="Net" value={formatPaise(q.data.totals.netPaise)} strong />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {from !== to ? <BucketTable title="By day" rows={q.data.byDay} dates /> : null}
              <BucketTable title="By mode" rows={q.data.byMode} />
              <BucketTable title="By collector" rows={q.data.byCollector} />
              <BucketTable title="By class" rows={q.data.byClass} />
              <BucketTable
                title="By fee head"
                rows={q.data.byHead}
                note="A part payment is split over an installment's heads in proportion."
                noCount
              />
            </div>
          </>
        )
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  strong,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
}) {
  return (
    <Card className="flex flex-col gap-0.5 p-4">
      <span className="text-sm text-muted">{label}</span>
      <span className={cn('tabular', strong ? 'text-2xl font-semibold' : 'text-xl font-medium')}>
        {value}
      </span>
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </Card>
  );
}

function BucketTable({
  title,
  rows,
  note,
  dates,
  noCount,
}: {
  title: string;
  rows: CollectionBucket[];
  note?: string;
  dates?: boolean;
  noCount?: boolean;
}) {
  const anyCancelled = rows.some((r) => r.cancelledPaise);
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        {note ? <p className="text-xs text-muted">{note}</p> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="h-9 px-4 font-medium">{title.replace('By ', '')}</th>
              {noCount ? null : <th className="h-9 px-4 text-right font-medium">Receipts</th>}
              <th className="h-9 px-4 text-right font-medium">Collected</th>
              {anyCancelled ? <th className="h-9 px-4 text-right font-medium">Cancelled</th> : null}
              <th className="h-9 px-4 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-border/70 last:border-0">
                <td className="h-10 px-4">{dates ? formatDate(r.label) : r.label}</td>
                {noCount ? null : <td className="px-4 text-right tabular">{r.count}</td>}
                <td className="px-4 text-right tabular">{formatPaise(r.paise)}</td>
                {anyCancelled ? (
                  <td className="px-4 text-right tabular text-muted">
                    {r.cancelledPaise ? `−${formatPaise(r.cancelledPaise)}` : '—'}
                  </td>
                ) : null}
                <td className="px-4 text-right font-medium tabular">{formatPaise(r.netPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function collectionCsv(r: CollectionReport) {
  downloadCsv(
    `fee-collection-${r.from}-to-${r.to}.csv`,
    [
      'When',
      'Day',
      'Entry',
      'Receipt no',
      'Student',
      'Admission no',
      'Class',
      'Mode',
      'Collector',
      'Amount (Rs)',
    ],
    r.entries.map((e) => [
      formatIst(e.at),
      e.day,
      e.kind === 'receipt' ? 'Receipt' : 'Cancelled',
      e.receiptNo,
      e.student,
      e.admissionNo,
      e.classLabel,
      PAYMENT_MODE_LABEL[e.mode],
      e.collector,
      rupees(e.amountPaise),
    ]),
  );
}

/* ---------------------------------------------------------------- defaulters */

function Defaulters() {
  const [days, setDays] = useState<string>('');
  const [classId, setClassId] = useState('');
  const overdueDays = days.trim() === '' ? undefined : Number(days);
  const q = useDefaulters({
    ...(overdueDays !== undefined && Number.isInteger(overdueDays) && overdueDays >= 0
      ? { overdueDays }
      : {}),
    ...(classId ? { classId } : {}),
  });
  const d = q.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Overdue by more than (days)</span>
          <input
            inputMode="numeric"
            value={days}
            placeholder={d ? String(d.overdueDays) : '0'}
            onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
            className={cn(inputClass, 'h-9 w-28 text-right tabular')}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Class</span>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className={cn(inputClass, 'h-9 min-w-36')}
          >
            <option value="">All classes</option>
            {d?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {d?.data.length ? (
          <Button size="sm" variant="ghost" onClick={() => defaultersCsv(d)}>
            <Download /> CSV
          </Button>
        ) : null}
      </div>

      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : d ? (
        d.data.length === 0 ? (
          <Card>
            <EmptyState icon={<FileBarChart />} title="Nobody is overdue">
              No student owes on an installment due more than {d.overdueDays} day
              {d.overdueDays === 1 ? '' : 's'} ago.
            </EmptyState>
          </Card>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="Students" value={String(d.totals.students)} />
              <Stat label="Overdue dues" value={formatPaise(d.totals.overduePaise)} />
              <Stat
                label="Late fines"
                value={formatPaise(d.totals.finePaise)}
                hint="charged or running"
              />
            </div>
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Defaulters, {d.year.label}</caption>
                  <thead>
                    <tr className="border-b border-border text-xs text-muted">
                      <th className="h-10 px-4 font-medium">Student</th>
                      <th className="h-10 px-4 font-medium">Parent</th>
                      <th className="h-10 px-4 font-medium">Overdue installments</th>
                      <th className="h-10 px-4 text-right font-medium">Owed</th>
                      <th className="h-10 px-4 text-right font-medium">Late fine</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((r) => (
                      <tr
                        key={r.studentId}
                        className="border-b border-border/70 align-top last:border-0"
                      >
                        <td className="px-4 py-2">
                          <span className="font-medium">{r.name}</span>
                          <span className="block text-xs text-muted">
                            {r.admissionNo} · {r.classLabel}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          {r.guardian ? (
                            <>
                              {r.guardian.name}
                              <a
                                href={`tel:${r.guardian.phone}`}
                                className="block text-xs text-muted underline"
                              >
                                {r.guardian.phone}
                              </a>
                            </>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-muted">
                          {r.installments.map((i) => (
                            <span key={i.name} className="block">
                              {i.name}: {formatPaise(i.outstandingPaise)} · {i.daysOverdue} days
                            </span>
                          ))}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right font-medium tabular">
                          {formatPaise(r.overduePaise)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right tabular text-muted">
                          {r.finePaise ? formatPaise(r.finePaise) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )
      ) : null}
    </div>
  );
}

function defaultersCsv(d: DefaultersReport) {
  downloadCsv(
    `fee-defaulters-${d.year.label}-${d.today}.csv`,
    [
      'Student',
      'Admission no',
      'Class',
      'Parent',
      'Phone',
      'Overdue installments',
      'Oldest (days)',
      'Owed (Rs)',
      'Late fine (Rs)',
    ],
    d.data.map((r) => [
      r.name,
      r.admissionNo,
      r.classLabel,
      r.guardian?.name ?? null,
      r.guardian?.phone ?? null,
      r.installments.map((i) => `${i.name} ${rupees(i.outstandingPaise)}`).join('; '),
      r.oldestDaysOverdue,
      rupees(r.overduePaise),
      rupees(r.finePaise),
    ]),
  );
}
