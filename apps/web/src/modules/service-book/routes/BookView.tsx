import { Plus, Strikethrough } from 'lucide-react';
import { useState } from 'react';
import {
  SERVICE_ENTRY_KINDS,
  SERVICE_ENTRY_LABEL,
  todayIst,
  type ServiceBook,
  type ServiceEntryKind,
  type ServiceLine,
} from '@usms/shared';
import { Badge, Button, Card, Field, Input, cn, toast, Select, DateInput } from '@usms/ui';
import { useServiceActions } from '../api';
import { fieldErrors } from '../errors';
import { Shell } from './Shell';

const fmt = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const tone = (k: ServiceLine['kind']) =>
  k === 'disciplinary'
    ? 'danger'
    : k === 'award'
      ? 'success'
      : k === 'joined' || k === 'left'
        ? 'info'
        : 'neutral';

/** One staff member's service book as a timeline (shared by the office page and "My"). */
export function BookView({ book }: { book: ServiceBook }) {
  const [adding, setAdding] = useState(false);
  const [striking, setStriking] = useState<ServiceLine | null>(null);
  const s = book.staff;
  const canStrike = (l: ServiceLine) =>
    !!l.id &&
    !l.struck &&
    book.canWrite &&
    (l.kind !== 'disciplinary' || book.canWriteDisciplinary);
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{s.name}</h2>
          <p className="text-sm text-muted">
            {[
              s.designation,
              s.employeeCode && `Code ${s.employeeCode}`,
              `joined ${fmt(s.joinedOn)}`,
              s.leftOn && `relieved ${fmt(s.leftOn)}`,
              s.qualification,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {book.canWrite ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Entry
          </Button>
        ) : null}
      </div>
      <ol className="relative flex flex-col gap-3 border-l border-border pl-5">
        {book.lines.map((l, i) => (
          <li key={l.id ?? `${l.kind}-${i}`} className="relative">
            <span
              aria-hidden
              className={cn(
                'absolute top-1.5 -left-[25px] size-2.5 rounded-full border-2 border-surface-1',
                l.kind === 'disciplinary' ? 'bg-danger' : 'bg-brand',
              )}
            />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-sm text-muted tabular-nums">{fmt(l.onDate)}</span>
              <Badge tone={tone(l.kind)}>{SERVICE_ENTRY_LABEL[l.kind]}</Badge>
              <span className={cn('font-medium', l.struck && 'text-muted line-through')}>
                {l.title}
              </span>
              {canStrike(l) ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Strike out ${l.title}`}
                  onClick={() => setStriking(l)}
                >
                  <Strikethrough aria-hidden />
                </Button>
              ) : null}
            </div>
            {l.details || l.orderRef ? (
              <p className={cn('text-sm', l.struck && 'text-muted line-through')}>
                {[l.details, l.orderRef && `Order ${l.orderRef}`].filter(Boolean).join(' · ')}
              </p>
            ) : null}
            <p className="text-xs text-muted">
              {l.source === 'staff'
                ? 'From the staff record'
                : l.source === 'payroll'
                  ? 'From payroll'
                  : l.writtenBy
                    ? `Written by ${l.writtenBy}`
                    : null}
              {l.struck
                ? ` · struck out${l.struck.by ? ` by ${l.struck.by}` : ''}: ${l.struck.reason}`
                : ''}
            </p>
          </li>
        ))}
      </ol>
      {adding ? <EntryDialog book={book} onClose={() => setAdding(false)} /> : null}
      {striking ? <StrikeDialog line={striking} onClose={() => setStriking(null)} /> : null}
    </Card>
  );
}

function EntryDialog({ book, onClose }: { book: ServiceBook; onClose: () => void }) {
  const { add } = useServiceActions();
  const kinds = SERVICE_ENTRY_KINDS.filter(
    (k) => k !== 'disciplinary' || book.canWriteDisciplinary,
  );
  const [f, setF] = useState({
    kind: 'post' as ServiceEntryKind,
    onDate: todayIst(),
    title: '',
    details: '',
    orderRef: '',
  });
  const errs = fieldErrors(add.error);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <Shell
      title={`Write in ${book.staff.name}’s book`}
      description="Lines can't be changed later, only struck out with a reason."
      onClose={onClose}
      onSubmit={() =>
        add.mutate(
          {
            staffId: book.staff.id,
            body: {
              kind: f.kind,
              onDate: f.onDate,
              title: f.title.trim(),
              details: f.details.trim() || null,
              orderRef: f.orderRef.trim() || null,
            },
          },
          {
            onSuccess: () => {
              toast.success('Written');
              onClose();
            },
          },
        )
      }
      busy={add.isPending}
      submit="Save"
      error={add.error && !Object.keys(errs).length ? add.error.message : null}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kind" error={errs.kind}>
          {(p) => (
            <Select {...p} value={f.kind} onChange={set('kind')}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {SERVICE_ENTRY_LABEL[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Date" error={errs.onDate}>
          {(p) => (
            <DateInput
              {...p}
              max={todayIst()}
              value={f.onDate}
              onChange={(value) => set('onDate')({ target: { value } })}
            />
          )}
        </Field>
      </div>
      <Field label="What" error={errs.title}>
        {(p) => <Input {...p} maxLength={120} value={f.title} onChange={set('title')} />}
      </Field>
      <Field label="Details (optional)" error={errs.details}>
        {(p) => <Input {...p} maxLength={1000} value={f.details} onChange={set('details')} />}
      </Field>
      <Field label="Order / letter no. (optional)" error={errs.orderRef}>
        {(p) => <Input {...p} maxLength={60} value={f.orderRef} onChange={set('orderRef')} />}
      </Field>
    </Shell>
  );
}

function StrikeDialog({ line, onClose }: { line: ServiceLine; onClose: () => void }) {
  const { strike } = useServiceActions();
  const [reason, setReason] = useState('');
  const errs = fieldErrors(strike.error);
  return (
    <Shell
      title="Strike out this line?"
      description={`${line.title}. It stays in the book, crossed out, with your reason.`}
      onClose={onClose}
      onSubmit={() =>
        strike.mutate({ id: line.id!, reason: reason.trim() }, { onSuccess: onClose })
      }
      busy={strike.isPending}
      submit="Strike out"
      error={strike.error && !Object.keys(errs).length ? strike.error.message : null}
    >
      <Field label="Why" error={errs.reason}>
        {(p) => (
          <Input
            {...p}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
    </Shell>
  );
}
