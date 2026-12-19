import { Link } from '@tanstack/react-router';
import { Inbox } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  PRIVACY_REQUEST_KIND_LABEL,
  PRIVACY_REQUEST_STATUS_LABEL,
  type PrivacyRequest,
  type PrivacyRequestKind,
  type PrivacyRequestStatus,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { api, unwrap } from '../../../lib/api';
import { formatIst } from '../../../lib/format';
import {
  useApproveRequest,
  useCreateRequest,
  useDeclineRequest,
  useFinishRequest,
  usePrivacyRequests,
} from '../api';
import { PrivacyTabs } from './PrivacyTabs';

const TONE: Record<PrivacyRequestStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  declined: 'danger',
  done: 'neutral',
};

/** Parents' requests for a copy or erasure: the office writes them down, the principal decides. */
export default function RequestsPage() {
  const q = usePrivacyRequests();
  const finish = useFinishRequest();
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<{ r: PrivacyRequest; approve: boolean } | null>(null);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Privacy requests</h1>
          <p className="text-sm text-muted">
            When a parent asks for a copy of their child’s data, or for it to be erased. To correct
            a detail, use Corrections under Students.
          </p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          Write down a request
        </Button>
      </header>
      <PrivacyTabs />
      {q.isError ? (
        <Card>
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        </Card>
      ) : !q.data ? (
        <Skeleton className="h-64" />
      ) : !q.data.data.length ? (
        <Card>
          <EmptyState icon={<Inbox />} title="No requests">
            Write one down when a parent asks, after checking who they are.
          </EmptyState>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {q.data.data.map((r) => (
            <Card key={r.id} className="flex flex-col gap-2 p-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">
                  {r.number}. {PRIVACY_REQUEST_KIND_LABEL[r.kind]}
                </h2>
                <Badge tone={TONE[r.status]}>{PRIVACY_REQUEST_STATUS_LABEL[r.status]}</Badge>
              </div>
              <p>
                {r.studentName} <span className="text-muted">({r.admissionNo})</span>
              </p>
              <p className="text-muted">
                Asked by {r.askedBy}. Checked: {r.identityCheck}. Written down by{' '}
                {r.createdByName ?? 'the office'}, {formatIst(r.createdAt)}.
              </p>
              {r.note ? <p>{r.note}</p> : null}
              {r.decidedAt ? (
                <p className="text-muted">
                  {r.status === 'declined' ? 'Declined' : 'Approved'} by{' '}
                  {r.decidedByName ?? 'the principal'}, {formatIst(r.decidedAt)}
                  {r.decisionNote ? `: ${r.decisionNote}` : '.'}
                </p>
              ) : null}
              {q.data.canDecide && r.status === 'pending' ? (
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setDeciding({ r, approve: true })}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDeciding({ r, approve: false })}
                  >
                    Decline
                  </Button>
                </div>
              ) : null}
              {q.data.canDecide && r.status === 'approved' ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button asChild size="sm" variant="primary">
                    <Link
                      to={'/privacy/requests/$requestId' as never}
                      params={{ requestId: r.id } as never}
                    >
                      Open the copy
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={finish.isPending && finish.variables === r.id}
                    onClick={() =>
                      finish.mutate(r.id, { onSuccess: () => toast.success('Request closed') })
                    }
                  >
                    Handed over
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </ul>
      )}
      {adding ? <AddDialog onClose={() => setAdding(false)} /> : null}
      {deciding ? <DecideDialog {...deciding} onClose={() => setDeciding(null)} /> : null}
    </div>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateRequest();
  const [kind, setKind] = useState<PrivacyRequestKind>('access');
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [student, setStudent] = useState<{ id: string; label: string } | null>(null);
  const [askedBy, setAskedBy] = useState('');
  const [identityCheck, setIdentityCheck] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setFind(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const found = useQuery({
    queryKey: ['students', 'privacy-find', find],
    enabled: find.length >= 2,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/students', {
          params: { query: { q: find, status: 'all', page: 1, pageSize: 10 } },
        }),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Write down a request"
        description="Check that the person is the child’s parent or guardian before you go on."
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!student) return;
            create.mutate(
              { studentId: student.id, kind, askedBy, identityCheck, ...(note ? { note } : {}) },
              {
                onSuccess: () => {
                  toast.success('Sent to the principal');
                  onClose();
                },
              },
            );
          }}
        >
          <Field label="They ask for">
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={kind}
                onChange={(e) => setKind(e.target.value as PrivacyRequestKind)}
              >
                {Object.entries(PRIVACY_REQUEST_KIND_LABEL).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {student ? (
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">{student.label}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setStudent(null)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Field label="Student" hint="Name or admission number. Former students too.">
                {(p) => (
                  <Input
                    {...p}
                    autoComplete="off"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                )}
              </Field>
              <ul className="flex flex-col">
                {found.data?.data.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2"
                      onClick={() =>
                        setStudent({ id: s.id, label: `${s.name} (${s.admissionNo})` })
                      }
                    >
                      {s.name} <span className="text-muted">({s.admissionNo})</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Field label="Who asked">
            {(p) => <Input {...p} value={askedBy} onChange={(e) => setAskedBy(e.target.value)} />}
          </Field>
          <Field
            label="How you checked who they are"
            hint="For example: came in person, known to the office. Don’t write ID numbers."
          >
            {(p) => (
              <Input
                {...p}
                value={identityCheck}
                onChange={(e) => setIdentityCheck(e.target.value)}
              />
            )}
          </Field>
          <Field label="Note (optional)">
            {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          {create.error ? (
            <p role="alert" className="text-sm text-danger">
              {create.error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={create.isPending}
              disabled={!student || askedBy.trim().length < 2 || identityCheck.trim().length < 5}
            >
              Send to the principal
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DecideDialog({
  r,
  approve,
  onClose,
}: {
  r: PrivacyRequest;
  approve: boolean;
  onClose: () => void;
}) {
  const yes = useApproveRequest();
  const no = useDeclineRequest();
  const [text, setText] = useState('');
  const erasing = approve && r.kind === 'erasure';
  const error = yes.error ?? no.error;
  const done = (message: string) => ({
    onSuccess: () => {
      toast.success(message);
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={
          !approve
            ? 'Decline this request?'
            : erasing
              ? `Erase ${r.studentName}’s data?`
              : 'Approve this request?'
        }
        description={
          erasing
            ? 'This can’t be undone. It erases the photo, documents, address, parents’ contacts and logins, health record and diary acknowledgements. The name, admission number, receipts, marks, attendance and certificates are kept.'
            : approve
              ? 'You can then open the copy, print it and hand it over.'
              : 'Say why, so the office can tell the parent.'
        }
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!approve) no.mutate({ id: r.id, reason: text }, done('Request declined'));
            else
              yes.mutate(
                { id: r.id, ...(erasing ? { confirm: text } : {}) },
                done(erasing ? 'Data erased' : 'Request approved'),
              );
          }}
        >
          {erasing || !approve ? (
            <Field label={erasing ? `Type ${r.admissionNo} to confirm` : 'Reason'}>
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={erasing ? 'destructive' : 'primary'}
              loading={yes.isPending || no.isPending}
              disabled={erasing ? text !== r.admissionNo : !approve && text.trim().length < 5}
            >
              {erasing ? 'Erase for good' : approve ? 'Approve' : 'Decline'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
