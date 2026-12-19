import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { CONSENT_STATE_LABEL } from '@usms/shared';
import { Button, Card, Dialog, DialogContent, ErrorState, Skeleton, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useAnswerConsents, useChildConsents } from './api';
import { ConsentAnswers } from './ConsentAnswers';

/** Parent home: the school's privacy notice, and yes / no for each purpose (privacy.md §4). */
export default function ChildConsentCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildConsents(studentId);
  const save = useAnswerConsents(studentId);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<Record<string, boolean | undefined>>({});

  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-32" aria-busy />;
  const { notice, lines, needsAnswer } = q.data;
  if (!notice) return null;

  const start = () => {
    // Answers to an older notice are asked again, not carried over.
    setValue(
      Object.fromEntries(lines.map((l) => [l.key, l.current ? l.state === 'given' : undefined])),
    );
    save.reset();
    setOpen(true);
  };
  const complete = notice.purposes.every((p) => value[p.key] !== undefined);

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <ShieldCheck className="size-4" aria-hidden /> <span>Privacy</span>
      </h2>
      {needsAnswer ? (
        <p className="text-sm">
          The school asks for your choices about {firstName}’s information. Please read the notice
          and answer.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3">
              <span>{l.title}</span>
              <span className="text-muted">{CONSENT_STATE_LABEL[l.state]}</span>
            </li>
          ))}
        </ul>
      )}
      <Button variant={needsAnswer ? 'primary' : 'outline'} className="self-start" onClick={start}>
        {needsAnswer ? 'Read and answer' : 'Read or change'}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="sm:max-w-xl"
          title="Privacy notice"
          description={`Your choices are for ${firstName}. You can change them here at any time.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={save.isPending}
                disabled={!complete}
                onClick={() =>
                  save.mutate(
                    {
                      noticeId: notice.id,
                      answers: notice.purposes.map((p) => ({ key: p.key, given: !!value[p.key] })),
                    },
                    {
                      onSuccess: () => {
                        setOpen(false);
                        toast.success('Your choices are saved');
                      },
                      onError: () => void q.refetch(),
                    },
                  )
                }
              >
                Save my choices
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm whitespace-pre-wrap">{notice.body}</p>
            <ConsentAnswers
              purposes={notice.purposes}
              value={value}
              onChange={(k, given) => setValue((v) => ({ ...v, [k]: given }))}
            />
            {save.error ? (
              <p role="alert" className="text-sm text-danger">
                {save.error.message}
              </p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
