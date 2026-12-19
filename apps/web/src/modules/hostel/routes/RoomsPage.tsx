import { t } from '../../../lib/i18n';
import { BedDouble, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  HOSTEL_BLOCK_KINDS,
  HOSTEL_BLOCK_KIND_LABEL,
  formatPaise,
  paiseToInput,
  parseRupees,
  todayIst,
  type HostelBed,
  type HostelBlockKind,
  type HostelRoom,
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
import { fieldErrors } from '../errors';
import { formatDate } from '../../../lib/format';
import { useHostelActions, useHostelSetup } from '../api';
import { HostelTabs } from './HostelTabs';
import { StudentPicker, type PickedStudent } from './StudentPicker';

type DialogState =
  | { kind: 'type' }
  | { kind: 'block' }
  | { kind: 'room'; blockId: string }
  | { kind: 'fee'; id: string; name: string; fee: number | null }
  | { kind: 'give'; bed: HostelBed; room: HostelRoom; block: string }
  | null;

/** Blocks, rooms and beds with who sleeps where; room types and their fees (slice 1). */
export default function RoomsPage() {
  const q = useHostelSetup();
  const [dialog, setDialog] = useState<DialogState>(null);
  const d = q.data;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Hostel</h1>
          <p className="text-sm text-muted">
            {d
              ? `${d.totals.beds} beds · ${d.totals.taken} taken · ${d.totals.free} free`
              : 'Blocks, rooms and beds.'}
          </p>
        </div>
        {d?.canManage ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setDialog({ kind: 'type' })}>
              <Plus aria-hidden /> Room type
            </Button>
            <Button variant="primary" onClick={() => setDialog({ kind: 'block' })}>
              <Plus aria-hidden /> Block
            </Button>
          </div>
        ) : null}
      </header>
      <HostelTabs />
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <>
          <Card className="p-5">
            <h2 className="mb-2 font-medium">Room types and monthly fee</h2>
            {d.roomTypes.length ? (
              <ul className="flex flex-col divide-y divide-border text-sm">
                {d.roomTypes.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {t.name}{' '}
                      <span className="text-muted">
                        · {t.rooms} {t.rooms === 1 ? 'room' : 'rooms'}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {t.monthlyFeePaise ? (
                        <span className="tabular-nums">
                          {formatPaise(t.monthlyFeePaise)} a month
                        </span>
                      ) : (
                        <Badge tone="warning">No fee yet</Badge>
                      )}
                      {d.canSetFees ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setDialog({
                              kind: 'fee',
                              id: t.id,
                              name: t.name,
                              fee: t.monthlyFeePaise,
                            })
                          }
                        >
                          Set fee
                        </Button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">
                Add a room type first, e.g. “Three-bed” or “Dormitory”.
              </p>
            )}
          </Card>
          {d.blocks.length ? (
            d.blocks.map((b) => (
              <Card key={b.id} className="flex flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-medium">
                    {b.name}{' '}
                    <span className="text-sm font-normal text-muted">
                      · {HOSTEL_BLOCK_KIND_LABEL[b.kind]}
                    </span>
                  </h2>
                  {d.canManage ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDialog({ kind: 'room', blockId: b.id })}
                    >
                      <Plus aria-hidden /> Room
                    </Button>
                  ) : null}
                </div>
                {b.rooms.length ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {b.rooms.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-[var(--radius-input)] border border-border p-3"
                      >
                        <p className="text-sm font-medium">
                          Room {r.name}{' '}
                          <span className="font-normal text-muted">
                            · {r.roomType.name}
                            {r.floor ? ` · ${r.floor}` : ''}
                          </span>
                          {!r.active ? <Badge tone="outline">Not in use</Badge> : null}
                        </p>
                        <ul className="mt-2 flex flex-col gap-1 text-sm">
                          {r.beds.map((bed) => (
                            <li key={bed.id} className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-2">
                                <BedDouble className="size-4 text-muted" aria-hidden />
                                <span className="tabular-nums">{bed.label}</span>
                                {bed.occupant ? (
                                  <span>
                                    {bed.occupant.name}
                                    {bed.occupant.startsOn > todayIst() ? (
                                      <span className="text-xs text-muted">
                                        {' '}
                                        from {formatDate(bed.occupant.startsOn)}
                                      </span>
                                    ) : null}
                                  </span>
                                ) : (
                                  <span className="text-muted">
                                    {bed.active ? 'Free' : 'Not in use'}
                                  </span>
                                )}
                              </span>
                              {!bed.occupant && bed.active && r.active && d.canAllot ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Give bed ${r.name}-${bed.label}`}
                                  onClick={() =>
                                    setDialog({ kind: 'give', bed, room: r, block: b.name })
                                  }
                                >
                                  Give
                                </Button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">No rooms yet.</p>
                )}
              </Card>
            ))
          ) : (
            <EmptyState title="No blocks yet">
              Add a block (a building or wing), then its rooms with their beds.
            </EmptyState>
          )}
        </>
      )}
      {dialog?.kind === 'type' ? <RoomTypeDialog onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'block' ? <BlockDialog onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'room' && d ? (
        <RoomDialog blockId={dialog.blockId} types={d.roomTypes} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'fee' ? <FeeDialog {...dialog} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'give' ? (
        <GiveBedDialog
          bedId={dialog.bed.id}
          label={`${dialog.block} · Room ${dialog.room.name} · Bed ${dialog.bed.label}`}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

export function Shell({
  title,
  description,
  onClose,
  onSubmit,
  busy,
  submit,
  error,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  submit: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md" title={title} description={description}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              {submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RoomTypeDialog({ onClose }: { onClose: () => void }) {
  const a = useHostelActions();
  const [name, setName] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <Shell
      title="Add a room type"
      description="Rooms of a type share a monthly fee."
      onClose={onClose}
      busy={a.addRoomType.isPending}
      submit="Add"
      onSubmit={() =>
        a.addRoomType.mutate(name, {
          onSuccess: () => {
            toast.success('Room type added');
            onClose();
          },
          onError: (e) => setErr(fieldErrors(e)),
        })
      }
    >
      <Field label="Name" hint="e.g. Three-bed, Dormitory" error={err.name}>
        {(p) => <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
    </Shell>
  );
}

function BlockDialog({ onClose }: { onClose: () => void }) {
  const a = useHostelActions();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HostelBlockKind>('mixed');
  const [err, setErr] = useState<Record<string, string>>({});
  return (
    <Shell
      title="Add a block"
      onClose={onClose}
      busy={a.addBlock.isPending}
      submit="Add"
      onSubmit={() =>
        a.addBlock.mutate(
          { name, kind },
          {
            onSuccess: () => {
              toast.success('Block added');
              onClose();
            },
            onError: (e) => setErr(fieldErrors(e)),
          },
        )
      }
    >
      <Field label="Name" hint="e.g. Ganga, Boys' hostel" error={err.name}>
        {(p) => <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="For">
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={kind}
            onChange={(e) => setKind(e.target.value as HostelBlockKind)}
          >
            {HOSTEL_BLOCK_KINDS.map((k) => (
              <option key={k} value={k}>
                {HOSTEL_BLOCK_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        )}
      </Field>
    </Shell>
  );
}

function RoomDialog({
  blockId,
  types,
  onClose,
}: {
  blockId: string;
  types: Array<{ id: string; name: string }>;
  onClose: () => void;
}) {
  const a = useHostelActions();
  const [v, setV] = useState({ name: '', floor: '', roomTypeId: types[0]?.id ?? '', beds: '3' });
  const [err, setErr] = useState<Record<string, string>>({});
  if (!types.length)
    return (
      <Shell title="Add a room" onClose={onClose} busy={false} submit="OK" onSubmit={onClose}>
        <p className="text-sm">Add a room type first.</p>
      </Shell>
    );
  return (
    <Shell
      title="Add a room"
      description="Beds are labelled A, B, C …"
      onClose={onClose}
      busy={a.addRoom.isPending}
      submit="Add"
      onSubmit={() =>
        a.addRoom.mutate(
          {
            blockId,
            name: v.name,
            floor: v.floor || null,
            roomTypeId: v.roomTypeId,
            beds: Number(v.beds),
          },
          {
            onSuccess: () => {
              toast.success('Room added');
              onClose();
            },
            onError: (e) => setErr(fieldErrors(e)),
          },
        )
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Room no." error={err.name}>
          {(p) => (
            <Input
              {...p}
              autoFocus
              value={v.name}
              onChange={(e) => setV({ ...v, name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Floor" error={err.floor}>
          {(p) => (
            <Input {...p} value={v.floor} onChange={(e) => setV({ ...v, floor: e.target.value })} />
          )}
        </Field>
      </div>
      <Field label="Room type" error={err.roomTypeId}>
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={v.roomTypeId}
            onChange={(e) => setV({ ...v, roomTypeId: e.target.value })}
          >
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Beds" error={err.beds}>
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            value={v.beds}
            onChange={(e) => setV({ ...v, beds: e.target.value })}
          />
        )}
      </Field>
    </Shell>
  );
}

function FeeDialog({
  id,
  name,
  fee,
  onClose,
}: {
  id: string;
  name: string;
  fee: number | null;
  onClose: () => void;
}) {
  const a = useHostelActions();
  const [v, setV] = useState(fee ? paiseToInput(fee) : '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title={`Monthly fee: ${name}`}
      description="Charged with each fee installment for every month a boarder has a bed of this type."
      onClose={onClose}
      busy={a.setFee.isPending}
      submit="Save"
      error={error}
      onSubmit={() => {
        const p = v.trim() ? parseRupees(v) : null;
        if (v.trim() && !p) return setError('Rupees, e.g. 3000');
        a.setFee.mutate(
          { id, monthlyFeePaise: p },
          {
            onSuccess: () => {
              toast.success('Fee saved');
              onClose();
            },
            onError: (e) => setError(e.message),
          },
        );
      }}
    >
      <Field label="Fee a month (₹)" hint="Leave empty for none yet">
        {(p) => (
          <Input
            {...p}
            autoFocus
            inputMode="decimal"
            value={v}
            onChange={(e) => setV(e.target.value)}
          />
        )}
      </Field>
    </Shell>
  );
}

function GiveBedDialog({
  bedId,
  label,
  onClose,
}: {
  bedId: string;
  label: string;
  onClose: () => void;
}) {
  const a = useHostelActions();
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [startsOn, setStartsOn] = useState(todayIst());
  const [err, setErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  return (
    <Shell
      title="Give a bed"
      description={label}
      onClose={onClose}
      busy={a.allot.isPending}
      submit="Give bed"
      error={error}
      onSubmit={() => {
        if (!student) return setErr({ studentId: 'Choose the student' });
        a.allot.mutate(
          { studentId: student.id, bedId, startsOn },
          {
            onSuccess: () => {
              toast.success(`${student.name} has the bed`);
              onClose();
            },
            onError: (e) => {
              setErr(fieldErrors(e));
              setError(e.message);
            },
          },
        );
      }}
    >
      <StudentPicker value={student} onChange={setStudent} error={err.studentId} />
      <Field label="First night" error={err.startsOn}>
        {(p) => (
          <Input
            {...p}
            type="date"
            value={startsOn}
            onChange={(e) => setStartsOn(e.target.value)}
          />
        )}
      </Field>
    </Shell>
  );
}
