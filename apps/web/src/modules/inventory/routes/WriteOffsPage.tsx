import { Check, ClipboardCheck, X } from 'lucide-react';
import { useState } from 'react';
import { INVENTORY_PERMISSIONS as P, type InventoryMovement } from '@usms/shared';
import { Button, Card, EmptyState, ErrorState, Field, Input, Skeleton, toast } from '@usms/ui';
import { formatDate } from '../../../lib/format';
import { useCan } from '../../../lib/bootstrap';
import { useInventoryActions, useMovements } from '../api';
import { InventoryTabs } from './InventoryTabs';
import { Shell } from './Shell';
import { moveLine } from './StorePage';

/** Stock short in a count, waiting for the principal (slice 2, §13 (5)). Disposals are on Assets. */
export default function WriteOffsPage() {
  const canApprove = useCan(P.writeOffApprove);
  const w = useMovements({ status: 'pending' });
  const [deciding, setDeciding] = useState<{
    m: InventoryMovement;
    decision: 'approve' | 'reject';
  } | null>(null);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Inventory</h1>
        <p className="text-sm text-muted">
          Stock found short in a count waits here until the principal writes it off.
        </p>
      </header>
      <InventoryTabs />
      {w.isError ? (
        <ErrorState detail={w.error.message} onRetry={() => void w.refetch()} />
      ) : !w.data ? (
        <Skeleton className="h-40" aria-busy />
      ) : !w.data.data.length ? (
        <EmptyState icon={<ClipboardCheck aria-hidden />} title="No write-offs waiting" />
      ) : (
        <Card className="p-0">
          <ul className="flex flex-col divide-y divide-border text-sm">
            {w.data.data.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <div className="font-medium">{m.item.name}</div>
                  <div>{moveLine(m)}</div>
                  <div className="text-xs text-muted">
                    {formatDate(m.onDate)}
                    {m.by ? ` · counted by ${m.by}` : ''}
                  </div>
                </div>
                {canApprove ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeciding({ m, decision: 'reject' })}
                    >
                      <X aria-hidden /> Refuse
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setDeciding({ m, decision: 'approve' })}
                    >
                      <Check aria-hidden /> Write off
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {deciding ? <DecideDialog {...deciding} onClose={() => setDeciding(null)} /> : null}
    </div>
  );
}

function DecideDialog({
  m,
  decision,
  onClose,
}: {
  m: InventoryMovement;
  decision: 'approve' | 'reject';
  onClose: () => void;
}) {
  const a = useInventoryActions();
  const [note, setNote] = useState('');
  return (
    <Shell
      title={
        decision === 'approve'
          ? `Write off ${-m.qty} ${m.item.unit} of ${m.item.name}?`
          : 'Refuse this write-off?'
      }
      description={m.reason ?? undefined}
      onClose={onClose}
      busy={a.decideWriteOff.isPending}
      submit={decision === 'approve' ? 'Write off' : 'Refuse'}
      error={a.decideWriteOff.error?.message}
      onSubmit={() =>
        a.decideWriteOff.mutate(
          { id: m.id, decision, note },
          {
            onSuccess: () => (
              toast.success(decision === 'approve' ? 'Written off' : 'Refused'),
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
