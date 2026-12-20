import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  History,
  Package,
  Pencil,
  Plus,
} from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import {
  INVENTORY_PERMISSIONS as P,
  formatPaise,
  parseRupees,
  todayIst,
  type InventoryItem,
  type InventoryMovement,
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
  DateInput,
  TableScroll,
} from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
import { formatDate } from '../../../lib/format';
import { useInventoryActions, useItems, useMovements } from '../api';
import { fieldErrors } from '../errors';
import { InventoryTabs } from './InventoryTabs';
import { Shell } from './Shell';
import { StaffPicker, type PickedStaff } from './StaffPicker';

type DialogState =
  | { kind: 'item'; item: InventoryItem | null }
  | { kind: 'in' | 'issue' | 'count' | 'history'; item: InventoryItem }
  | null;

/** Store items with stock on hand; stock in, issue, count (slices 1–2). */
export default function StorePage() {
  const canStock = useCan(P.stockRead);
  return canStock ? <Store /> : <Navigate to={'/inventory/assets' as never} replace />;
}

function Store() {
  const search = useSearch({ strict: false }) as { low?: string };
  const navigate = useNavigate();
  const low = search.low === '1';
  const [q, setQ] = useState('');
  const items = useItems(q.trim(), low);
  const [dialog, setDialog] = useState<DialogState>(null);
  const d = items.data;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Inventory"
        actions={
          d?.canManage ? (
            <Button variant="primary" onClick={() => setDialog({ kind: 'item', item: null })}>
              <Plus aria-hidden /> Item
            </Button>
          ) : null
        }
      >
        {d
          ? `${d.counts.items} ${d.counts.items === 1 ? 'item' : 'items'} · ${d.counts.low} low on stock${d.counts.pending ? ` · ${d.counts.pending} ${d.counts.pending === 1 ? 'write-off' : 'write-offs'} waiting` : ''}`
          : 'The school store.'}
      </PageHeader>
      <InventoryTabs />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search items"
          placeholder="Search items"
          className="max-w-xs"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={low}
            onChange={(e) =>
              void navigate({
                to: '/inventory' as never,
                search: (e.target.checked ? { low: '1' } : {}) as never,
              })
            }
          />
          Low on stock only
        </label>
      </div>
      {items.isError ? (
        <ErrorState detail={items.error.message} onRetry={() => void items.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : !d.data.length ? (
        <EmptyState
          icon={<Package aria-hidden />}
          title={low ? 'Nothing is low on stock' : q ? 'No items match' : 'No items yet'}
        >
          {d.canManage && !q && !low
            ? 'Add what the store keeps: chalk, paper, cleaning liquid…'
            : null}
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Item</th>
                  <th className="px-4 py-2 text-right font-medium">On hand</th>
                  <th className="px-4 py-2 text-right font-medium">Reorder at</th>
                  <th className="px-4 py-2 text-right font-medium">Last price</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {d.data.map((i) => (
                  <tr key={i.id} className="border-b border-border/70 last:border-0">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{i.name}</span>
                        {i.low ? <Badge tone="warning">Low</Badge> : null}
                        {!i.active ? <Badge tone="outline">Not used</Badge> : null}
                      </div>
                      {i.category ? <div className="text-xs text-muted">{i.category}</div> : null}
                    </td>
                    <td data-label="On hand" className="px-4 py-2 text-right tabular-nums">
                      {i.onHand} {i.unit}
                    </td>
                    <td
                      data-label="Reorder at"
                      className="px-4 py-2 text-right tabular-nums text-muted"
                    >
                      {i.reorderLevel || '—'}
                    </td>
                    <td
                      data-label="Last price"
                      className="px-4 py-2 text-right tabular-nums text-muted"
                    >
                      {i.lastPricePaise === null
                        ? '—'
                        : `${formatPaise(i.lastPricePaise)} / ${i.unit}`}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {d.canManage ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Stock in ${i.name}`}
                              onClick={() => setDialog({ kind: 'in', item: i })}
                            >
                              <ArrowDownToLine aria-hidden /> In
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Issue ${i.name}`}
                              disabled={i.onHand === 0}
                              onClick={() => setDialog({ kind: 'issue', item: i })}
                            >
                              <ArrowUpFromLine aria-hidden /> Issue
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Count ${i.name}`}
                              onClick={() => setDialog({ kind: 'count', item: i })}
                            >
                              <ClipboardCheck aria-hidden /> Count
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Change ${i.name}`}
                              onClick={() => setDialog({ kind: 'item', item: i })}
                            >
                              <Pencil aria-hidden />
                            </Button>
                          </>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`History of ${i.name}`}
                          onClick={() => setDialog({ kind: 'history', item: i })}
                        >
                          <History aria-hidden />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
      {dialog?.kind === 'item' ? (
        <ItemDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'in' ? (
        <StockInDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'issue' ? (
        <IssueDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'count' ? (
        <CountDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'history' ? (
        <HistoryDialog item={dialog.item} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

function ItemDialog({ item, onClose }: { item: InventoryItem | null; onClose: () => void }) {
  const a = useInventoryActions();
  const [f, setF] = useState({
    name: item?.name ?? '',
    unit: item?.unit ?? '',
    category: item?.category ?? '',
    reorderLevel: String(item?.reorderLevel ?? 0),
    active: item?.active ?? true,
  });
  const m = item ? a.updateItem : a.addItem;
  const errs = fieldErrors(m.error);
  return (
    <Shell
      title={item ? `Change ${item.name}` : 'Add an item'}
      onClose={onClose}
      busy={m.isPending}
      submit="Save"
      error={m.error && !Object.keys(errs).length ? m.error.message : null}
      onSubmit={() => {
        const body = {
          name: f.name,
          unit: f.unit,
          category: f.category,
          reorderLevel: Number(f.reorderLevel) || 0,
          ...(item ? { active: f.active } : {}),
        };
        const done = { onSuccess: () => (toast.success('Item saved'), onClose()) };
        if (item) a.updateItem.mutate({ id: item.id, body }, done);
        else a.addItem.mutate(body, done);
      }}
    >
      <Field label="Item" error={errs.name}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Counted in" hint="box, ream, piece…" error={errs.unit}>
          {(p) => (
            <Input {...p} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
          )}
        </Field>
        <Field label="Low at" hint="0 = never" error={errs.reorderLevel}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              value={f.reorderLevel}
              onChange={(e) => setF({ ...f, reorderLevel: e.target.value.replace(/\D/g, '') })}
            />
          )}
        </Field>
      </div>
      <Field label="Category" hint="Optional, e.g. Stationery" error={errs.category}>
        {(p) => (
          <Input
            {...p}
            value={f.category}
            onChange={(e) => setF({ ...f, category: e.target.value })}
          />
        )}
      </Field>
      {item ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.active}
            onChange={(e) => setF({ ...f, active: e.target.checked })}
          />
          Still kept in the store
        </label>
      ) : null}
    </Shell>
  );
}

function StockInDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const a = useInventoryActions();
  const [f, setF] = useState({ qty: '', price: '', supplier: '', billNo: '', onDate: todayIst() });
  const [error, setError] = useState<string | null>(null);
  const errs = fieldErrors(a.stockIn.error);
  return (
    <Shell
      title={`Stock in: ${item.name}`}
      description="A purchase into the store, from the bill."
      onClose={onClose}
      busy={a.stockIn.isPending}
      submit="Add to stock"
      error={
        error ?? (a.stockIn.error && !Object.keys(errs).length ? a.stockIn.error.message : null)
      }
      onSubmit={() => {
        const price = parseRupees(f.price);
        if (price === null) return setError('Price a unit in rupees, e.g. 45');
        setError(null);
        a.stockIn.mutate(
          {
            itemId: item.id,
            qty: Number(f.qty) || 0,
            unitPricePaise: price,
            supplier: f.supplier,
            billNo: f.billNo,
            onDate: f.onDate,
          },
          { onSuccess: () => (toast.success(`${f.qty} ${item.unit} added`), onClose()) },
        );
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={`How many (${item.unit})`} error={errs.qty}>
          {(p) => (
            <Input
              {...p}
              autoFocus
              inputMode="numeric"
              value={f.qty}
              onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })}
            />
          )}
        </Field>
        <Field label={`Price a ${item.unit} (₹)`} error={errs.unitPricePaise}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={f.price}
              onChange={(e) => setF({ ...f, price: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label="Supplier" error={errs.supplier}>
        {(p) => (
          <Input
            {...p}
            value={f.supplier}
            onChange={(e) => setF({ ...f, supplier: e.target.value })}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Bill no." error={errs.billNo}>
          {(p) => (
            <Input
              {...p}
              value={f.billNo}
              onChange={(e) => setF({ ...f, billNo: e.target.value })}
            />
          )}
        </Field>
        <Field label="Received on" error={errs.onDate}>
          {(p) => (
            <DateInput
              {...p}
              max={todayIst()}
              value={f.onDate}
              onChange={(iso) => setF({ ...f, onDate: iso })}
            />
          )}
        </Field>
      </div>
    </Shell>
  );
}

function IssueDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const a = useInventoryActions();
  const [qty, setQty] = useState('');
  const [staff, setStaff] = useState<PickedStaff | null>(null);
  const [place, setPlace] = useState('');
  const [reason, setReason] = useState('');
  const [onDate, setOnDate] = useState(todayIst());
  const errs = fieldErrors(a.issue.error);
  return (
    <Shell
      title={`Issue: ${item.name}`}
      description={`${item.onHand} ${item.unit} in the store.`}
      onClose={onClose}
      busy={a.issue.isPending}
      submit="Issue"
      error={a.issue.error && !Object.keys(errs).length ? a.issue.error.message : null}
      onSubmit={() =>
        a.issue.mutate(
          {
            itemId: item.id,
            qty: Number(qty) || 0,
            toStaffId: staff?.id ?? null,
            toPlace: place,
            reason,
            onDate,
          },
          { onSuccess: () => (toast.success(`${qty} ${item.unit} issued`), onClose()) },
        )
      }
    >
      <Field label={`How many (${item.unit})`} error={errs.qty}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
          />
        )}
      </Field>
      <Field label="To a staff member" error={errs.toStaffId}>
        {(p) => <StaffPicker id={p.id} value={staff} onChange={setStaff} />}
      </Field>
      <Field
        label="Or to a room / department"
        hint="e.g. Science lab, Class 6 A"
        error={errs.toPlace}
      >
        {(p) => <Input {...p} value={place} onChange={(e) => setPlace(e.target.value)} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="For" hint="Optional" error={errs.reason}>
          {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <Field label="On" error={errs.onDate}>
          {(p) => (
            <DateInput {...p} max={todayIst()} value={onDate} onChange={(iso) => setOnDate(iso)} />
          )}
        </Field>
      </div>
    </Shell>
  );
}

function CountDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const a = useInventoryActions();
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState('');
  const errs = fieldErrors(a.count.error);
  const n = counted === '' ? null : Number(counted);
  const diff = n === null ? 0 : n - item.onHand;
  return (
    <Shell
      title={`Count: ${item.name}`}
      description={`The store shows ${item.onHand} ${item.unit}. Type what is on the shelf.`}
      onClose={onClose}
      busy={a.count.isPending}
      submit="Save count"
      error={a.count.error && !Object.keys(errs).length ? a.count.error.message : null}
      onSubmit={() =>
        a.count.mutate(
          { itemId: item.id, counted: n ?? -1, reason },
          {
            onSuccess: (m) => {
              toast.success(
                m.status === 'pending' ? 'Sent to the principal to write off' : 'Stock corrected',
              );
              onClose();
            },
          },
        )
      }
    >
      <Field label={`On the shelf (${item.unit})`} error={errs.counted}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            inputMode="numeric"
            value={counted}
            onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))}
          />
        )}
      </Field>
      {diff < 0 ? (
        <p className="text-sm text-warning">
          {-diff} {item.unit} short: this is a write-off, and the stock changes once the principal
          approves it.
        </p>
      ) : diff > 0 ? (
        <p className="text-sm text-muted">
          {diff} {item.unit} more than the store shows: added at once.
        </p>
      ) : null}
      <Field label="Why" hint="e.g. Damp, thrown away" error={errs.reason}>
        {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Shell>
  );
}

export function moveLine(m: InventoryMovement) {
  const n = `${Math.abs(m.qty)} ${m.item.unit}`;
  if (m.kind === 'in')
    return `In ${n}${m.unitPricePaise !== null ? ` at ${formatPaise(m.unitPricePaise)}` : ''}${m.supplier ? ` from ${m.supplier}` : ''}${m.billNo ? ` (bill ${m.billNo})` : ''}`;
  if (m.kind === 'issue')
    return `Issued ${n} to ${m.to ?? '—'}${m.reason ? ` for ${m.reason}` : ''}`;
  return `${m.qty > 0 ? 'Count: found' : 'Write-off:'} ${n}${m.reason ? ` · ${m.reason}` : ''}`;
}

const STATUS_BADGE = {
  pending: ['warning', 'Waiting for the principal'],
  rejected: ['danger', 'Refused'],
} as const;

function HistoryDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const h = useMovements({ itemId: item.id });
  return (
    <Shell
      title={`History: ${item.name}`}
      onClose={onClose}
      busy={false}
      submit="Done"
      onSubmit={onClose}
    >
      {h.isError ? (
        <ErrorState detail={h.error.message} onRetry={() => void h.refetch()} />
      ) : !h.data ? (
        <Skeleton className="h-32" aria-busy />
      ) : !h.data.data.length ? (
        <p className="text-sm text-muted">Nothing yet.</p>
      ) : (
        <ul className="flex max-h-80 flex-col divide-y divide-border overflow-y-auto text-sm">
          {h.data.data.map((m) => (
            <li key={m.id} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span>{moveLine(m)}</span>
                {m.status !== 'done' ? (
                  <Badge tone={STATUS_BADGE[m.status][0]}>{STATUS_BADGE[m.status][1]}</Badge>
                ) : null}
              </div>
              <div className="text-xs text-muted">
                {formatDate(m.onDate)}
                {m.by ? ` · ${m.by}` : ''}
                {m.decidedBy ? ` · decided by ${m.decidedBy}` : ''}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
