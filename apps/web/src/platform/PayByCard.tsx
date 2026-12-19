import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import type { Invoice } from '@usms/shared';
import { Badge, Button, Card, Dialog, DialogContent, Field, Input, toast } from '@usms/ui';
import { ApiError } from '../lib/api';
import { useExtendInvoice } from './api';

/**
 * The last day to pay and what happens after it (ADR-026 (8), (13)–(17)). An operator can give
 * this school longer, with a reason; it takes effect at once.
 */

const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const fmt = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

export function PayByCard({ invoice: i }: { invoice: Invoice }) {
  const [open, setOpen] = useState(false);
  if (i.balance.balancePaise <= 0) return null;
  const then =
    i.kind === 'messaging'
      ? "new SMS and email on EakPustak's account stop"
      : "the school's paid modules are view only (attendance, health, visitors and hostel keep working)";
  return (
    <Card className="mx-auto flex w-full max-w-3xl flex-wrap items-start justify-between gap-3 p-4 text-sm print:hidden">
      <div className="flex max-w-xl flex-col gap-1">
        <h2 className="flex items-center gap-2 font-medium">
          <CalendarClock className="size-4 text-muted" aria-hidden />
          {i.overdue ? 'Overdue since' : 'Pay by'} {fmt(i.payBy)}
          {i.overdue ? <Badge tone="danger">Overdue</Badge> : null}
        </h2>
        <p className="text-muted">
          {i.overdue
            ? `Until it is paid in full, ${then}.`
            : `If it isn't paid in full by then, ${then}.`}
        </p>
        {i.extension ? (
          <p className="text-muted">
            Due {fmt(i.dueOn)}; last day changed: {i.extension.reason}
          </p>
        ) : null}
      </div>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Change last day
      </Button>
      {open ? <ExtendDialog invoice={i} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

function ExtendDialog({ invoice: i, onClose }: { invoice: Invoice; onClose: () => void }) {
  const extend = useExtendInvoice(i.id);
  const [payBy, setPayBy] = useState(i.payBy);
  const [reason, setReason] = useState('');
  const problems =
    extend.error instanceof ApiError
      ? (extend.error.problem.errors as Array<{ path: string; message: string }> | undefined)
      : undefined;
  const err = (path: string) => problems?.find((e) => e.path === path)?.message;
  const other = extend.error && !problems ? extend.error.message : null;
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={`Last day to pay ${i.number}`}
        description="The invoice itself doesn't change. The school's modules open or close at once."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={extend.isPending}
              onClick={() =>
                extend.mutate(
                  { payBy, reason },
                  {
                    onSuccess: () => {
                      toast.success(`Last day to pay is now ${fmt(payBy)}`);
                      onClose();
                    },
                  },
                )
              }
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Last day to pay" error={err('payBy')}>
            {(p) => (
              <Input
                {...p}
                type="date"
                min={i.dueOn}
                value={payBy}
                onChange={(e) => setPayBy(e.target.value)}
              />
            )}
          </Field>
          <Field label="Reason" hint="e.g. Cheque waiting to clear" error={err('reason')}>
            {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {other ? (
            <p role="alert" className="text-sm text-danger">
              {other}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
