import { Check, Monitor, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
  INVENTORY_ASSET_STATUS_LABEL,
  INVENTORY_CONDITIONS,
  INVENTORY_CONDITION_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  type InventoryAsset,
  type InventoryAssetStatus,
  type InventoryCondition,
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
  DateInput,
  TableScroll,
} from '@usms/ui';
import { formatDate } from '../../../lib/format';
import { useAssets, useInventoryActions } from '../api';
import { fieldErrors } from '../errors';
import { InventoryTabs } from './InventoryTabs';
import { Shell } from './Shell';
import { StaffPicker, type PickedStaff } from './StaffPicker';

type DialogState =
  | { kind: 'edit'; asset: InventoryAsset | null }
  | { kind: 'dispose'; asset: InventoryAsset }
  | { kind: 'decide'; asset: InventoryAsset; decision: 'approve' | 'reject' }
  | null;

const VIEWS: Array<[InventoryAssetStatus | undefined, string]> = [
  ['in_use', 'In use'],
  ['disposal_pending', 'Waiting'],
  ['disposed', 'Disposed of'],
  [undefined, 'All'],
];

/** The asset register: tag, location, custodian, condition; disposal with the principal (slice 3). */
export default function AssetsPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<InventoryAssetStatus | undefined>('in_use');
  const list = useAssets(q.trim(), status);
  const [dialog, setDialog] = useState<DialogState>(null);
  const d = list.data;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Inventory"
        actions={
          d?.canManage ? (
            <Button variant="primary" onClick={() => setDialog({ kind: 'edit', asset: null })}>
              <Plus aria-hidden /> Asset
            </Button>
          ) : null
        }
      >
        {d
          ? `${d.counts.inUse} ${d.counts.inUse === 1 ? 'asset' : 'assets'} in use${d.counts.pending ? ` · ${d.counts.pending} ${d.counts.pending === 1 ? 'disposal' : 'disposals'} waiting` : ''} · ${d.counts.disposed} disposed of`
          : 'The asset register.'}
      </PageHeader>
      <InventoryTabs />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search assets"
          placeholder="Tag, name, place"
          className="max-w-xs"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1">
          {VIEWS.map(([v, label]) => (
            <Button
              key={label}
              size="sm"
              variant={status === v ? 'primary' : 'outline'}
              aria-pressed={status === v}
              onClick={() => setStatus(v)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {list.isError ? (
        <ErrorState detail={list.error.message} onRetry={() => void list.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : !d.data.length ? (
        <EmptyState icon={<Monitor aria-hidden />} title={q ? 'No assets match' : 'No assets here'}>
          {d.canManage && !q && status === 'in_use'
            ? 'Add computers, furniture, projectors… each with its own tag.'
            : null}
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Tag</th>
                  <th className="px-4 py-2 font-medium">Asset</th>
                  <th className="px-4 py-2 font-medium">Where · who</th>
                  <th className="px-4 py-2 font-medium">Condition</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {d.data.map((x) => (
                  <tr key={x.id} className="border-b border-border/70 align-top last:border-0">
                    <td className="px-4 py-2 font-mono">{x.tag}</td>
                    <td data-label="Asset" className="px-4 py-2">
                      <div className="font-medium">{x.name}</div>
                      <div className="text-xs text-muted">
                        {[
                          x.category,
                          x.pricePaise !== null ? formatPaise(x.pricePaise) : null,
                          x.purchasedOn ? `bought ${formatDate(x.purchasedOn)}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {x.status !== 'in_use' ? (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                          <Badge tone={x.status === 'disposed' ? 'neutral' : 'warning'}>
                            {INVENTORY_ASSET_STATUS_LABEL[x.status]}
                          </Badge>
                          <span className="text-muted">
                            {x.disposeReason}
                            {x.disposedOn ? ` · ${formatDate(x.disposedOn)}` : ''}
                          </span>
                        </div>
                      ) : x.decisionNote ? (
                        <div className="mt-1 text-xs text-muted">
                          Disposal refused: {x.decisionNote}
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Where · who" className="px-4 py-2">
                      <div>{x.location ?? '—'}</div>
                      <div className="text-xs text-muted">{x.custodian?.name ?? ''}</div>
                    </td>
                    <td data-label="Condition" className="px-4 py-2">
                      <Badge
                        tone={
                          x.condition === 'broken' || x.condition === 'poor' ? 'warning' : 'outline'
                        }
                      >
                        {INVENTORY_CONDITION_LABEL[x.condition]}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {x.status === 'in_use' && d.canManage ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Change ${x.tag}`}
                              onClick={() => setDialog({ kind: 'edit', asset: x })}
                            >
                              <Pencil aria-hidden />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Dispose of ${x.tag}`}
                              onClick={() => setDialog({ kind: 'dispose', asset: x })}
                            >
                              <Trash2 aria-hidden />
                            </Button>
                          </>
                        ) : null}
                        {x.status === 'disposal_pending' && d.canApprove ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDialog({ kind: 'decide', asset: x, decision: 'reject' })
                              }
                            >
                              <X aria-hidden /> Keep
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                setDialog({ kind: 'decide', asset: x, decision: 'approve' })
                              }
                            >
                              <Check aria-hidden /> Dispose
                            </Button>
                          </>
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
      {dialog?.kind === 'edit' ? (
        <AssetDialog asset={dialog.asset} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'dispose' ? (
        <DisposeDialog asset={dialog.asset} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'decide' ? (
        <DecideDialog
          asset={dialog.asset}
          decision={dialog.decision}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

function AssetDialog({ asset, onClose }: { asset: InventoryAsset | null; onClose: () => void }) {
  const a = useInventoryActions();
  const [f, setF] = useState({
    tag: '',
    name: asset?.name ?? '',
    category: asset?.category ?? '',
    location: asset?.location ?? '',
    condition: (asset?.condition ?? 'good') as InventoryCondition,
    purchasedOn: asset?.purchasedOn ?? '',
    price: asset?.pricePaise != null ? paiseToInput(asset.pricePaise) : '',
    supplier: asset?.supplier ?? '',
    billNo: asset?.billNo ?? '',
    notes: asset?.notes ?? '',
  });
  const [custodian, setCustodian] = useState<PickedStaff | null>(asset?.custodian ?? null);
  const [error, setError] = useState<string | null>(null);
  const m = asset ? a.updateAsset : a.addAsset;
  const errs = fieldErrors(m.error);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <Shell
      title={asset ? `Change ${asset.tag}` : 'Add an asset'}
      onClose={onClose}
      busy={m.isPending}
      submit="Save"
      error={error ?? (m.error && !Object.keys(errs).length ? m.error.message : null)}
      onSubmit={() => {
        const price = f.price.trim() ? parseRupees(f.price) : null;
        if (f.price.trim() && price === null) return setError('Price in rupees, e.g. 35000');
        setError(null);
        const body = {
          name: f.name,
          category: f.category,
          location: f.location,
          custodianStaffId: custodian?.id ?? null,
          condition: f.condition,
          purchasedOn: f.purchasedOn || null,
          pricePaise: price,
          supplier: f.supplier,
          billNo: f.billNo,
          notes: f.notes,
        };
        const done = { onSuccess: () => (toast.success('Asset saved'), onClose()) };
        if (asset) a.updateAsset.mutate({ id: asset.id, body }, done);
        else a.addAsset.mutate({ ...body, tag: f.tag }, done);
      }}
    >
      <div className="grid grid-cols-3 gap-3">
        {asset ? null : (
          <Field label="Tag" hint="Empty = next AST no." error={errs.tag}>
            {(p) => <Input {...p} value={f.tag} onChange={set('tag')} />}
          </Field>
        )}
        <div className={asset ? 'col-span-3' : 'col-span-2'}>
          <Field label="What it is" error={errs.name}>
            {(p) => <Input {...p} autoFocus value={f.name} onChange={set('name')} />}
          </Field>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category" hint="e.g. Computers" error={errs.category}>
          {(p) => <Input {...p} value={f.category} onChange={set('category')} />}
        </Field>
        <Field label="Condition" error={errs.condition}>
          {(p) => (
            <Select {...p} value={f.condition} onChange={set('condition')}>
              {INVENTORY_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {INVENTORY_CONDITION_LABEL[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Where it is" hint="Room or department" error={errs.location}>
        {(p) => <Input {...p} value={f.location} onChange={set('location')} />}
      </Field>
      <Field label="Looked after by" hint="Optional" error={errs.custodianStaffId}>
        {(p) => <StaffPicker id={p.id} value={custodian} onChange={setCustodian} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Bought on" error={errs.purchasedOn}>
          {(p) => (
            <DateInput
              {...p}
              max={todayIst()}
              value={f.purchasedOn}
              onChange={(value) => set('purchasedOn')({ target: { value } })}
            />
          )}
        </Field>
        <Field label="Price (₹)" error={errs.pricePaise}>
          {(p) => <Input {...p} inputMode="decimal" value={f.price} onChange={set('price')} />}
        </Field>
        <Field label="Supplier" error={errs.supplier}>
          {(p) => <Input {...p} value={f.supplier} onChange={set('supplier')} />}
        </Field>
        <Field label="Bill no." error={errs.billNo}>
          {(p) => <Input {...p} value={f.billNo} onChange={set('billNo')} />}
        </Field>
      </div>
      <Field label="Notes" error={errs.notes}>
        {(p) => <Input {...p} value={f.notes} onChange={set('notes')} />}
      </Field>
    </Shell>
  );
}

function DisposeDialog({ asset, onClose }: { asset: InventoryAsset; onClose: () => void }) {
  const a = useInventoryActions();
  const [reason, setReason] = useState('');
  const errs = fieldErrors(a.dispose.error);
  return (
    <Shell
      title={`Dispose of ${asset.tag} ${asset.name}?`}
      description="The principal approves before it leaves the register."
      onClose={onClose}
      busy={a.dispose.isPending}
      submit="Ask the principal"
      error={a.dispose.error && !errs.reason ? a.dispose.error.message : null}
      onSubmit={() =>
        a.dispose.mutate(
          { id: asset.id, reason },
          { onSuccess: () => (toast.success('Sent to the principal'), onClose()) },
        )
      }
    >
      <Field label="Why" hint="e.g. Broken beyond repair" error={errs.reason}>
        {(p) => (
          <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
      </Field>
    </Shell>
  );
}

function DecideDialog({
  asset,
  decision,
  onClose,
}: {
  asset: InventoryAsset;
  decision: 'approve' | 'reject';
  onClose: () => void;
}) {
  const a = useInventoryActions();
  const [note, setNote] = useState('');
  return (
    <Shell
      title={
        decision === 'approve'
          ? `Dispose of ${asset.tag} ${asset.name}?`
          : `Keep ${asset.tag} ${asset.name}?`
      }
      description={asset.disposeReason ?? undefined}
      onClose={onClose}
      busy={a.decideAsset.isPending}
      submit={decision === 'approve' ? 'Dispose of it' : 'Keep it'}
      error={a.decideAsset.error?.message}
      onSubmit={() =>
        a.decideAsset.mutate(
          { id: asset.id, decision, note },
          {
            onSuccess: () => (
              toast.success(decision === 'approve' ? 'Disposed of' : 'Kept in use'),
              onClose()
            ),
          },
        )
      }
    >
      <Field label="Note" hint="Optional; the store keeper sees it">
        {(p) => <Input {...p} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </Shell>
  );
}
