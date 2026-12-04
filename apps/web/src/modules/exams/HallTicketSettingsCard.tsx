import { Ticket } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { HALL_TICKET_INSTRUCTIONS_MAX } from '@usms/shared';
import { Button, Card, ErrorState, Skeleton, cn, inputClass, toast } from '@usms/ui';
import { useHallTicketSettings, useSaveHallTicketSettings } from './api';
import { fieldErrors } from './errors';

/**
 * What every hall ticket prints (exams slice 9, exams.md §13 (21)–(24)): the school's exam
 * instructions. Photo comes from the student's profile; the signature follows the report card.
 */
export default function HallTicketSettingsCard() {
  const q = useHallTicketSettings();
  const save = useSaveHallTicketSettings();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const saved = q.data?.instructions ?? '';
  useEffect(() => setText(saved), [saved]);
  if (q.isPending) return <Skeleton className="h-40 w-full rounded-[10px]" />;
  if (q.isError)
    return (
      <Card className="p-4">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  const { canManage } = q.data;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    save.mutate(
      { instructions: text },
      {
        onSuccess: () => toast.success('Hall ticket instructions saved'),
        onError: (err) => setError(fieldErrors(err).instructions ?? err.message),
      },
    );
  };

  return (
    <Card className="flex flex-col gap-3 p-4" aria-labelledby="hall-ticket-settings">
      <div className="flex flex-col gap-1">
        <h2 id="hall-ticket-settings" className="flex items-center gap-2 font-semibold">
          <Ticket className="size-4 text-muted" aria-hidden /> Hall tickets
        </h2>
        <p className="text-sm text-muted">
          Every ticket shows the student&apos;s photo (or a box to paste one), class, roll no., the
          exam&apos;s dates and the principal&apos;s signature as set for report cards. Print them
          from an exam&apos;s date sheet.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="ticket-instructions" className="text-sm font-medium">
          Instructions printed on every ticket
        </label>
        <textarea
          id="ticket-instructions"
          rows={5}
          readOnly={!canManage}
          maxLength={HALL_TICKET_INSTRUCTIONS_MAX}
          value={text}
          placeholder="e.g. Reach 30 minutes early. Bring this ticket to every paper. No phones."
          aria-invalid={error ? true : undefined}
          aria-describedby="ticket-instructions-hint"
          onChange={(e) => setText(e.target.value)}
          className={cn(inputClass, 'h-auto min-h-24 py-2')}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            id="ticket-instructions-hint"
            role={error ? 'alert' : undefined}
            className={cn('text-xs', error ? 'text-danger' : 'text-muted')}
          >
            {error ??
              (canManage
                ? `${text.length} / ${HALL_TICKET_INSTRUCTIONS_MAX}; leave blank for none`
                : 'Only the office and principal change these.')}
          </span>
          {canManage ? (
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={save.isPending}
              disabled={text.trim() === saved}
            >
              Save instructions
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
