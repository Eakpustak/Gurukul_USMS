import { FileText, ImageIcon, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  HOMEWORK_HAND_IN_MAX_BYTES,
  HOMEWORK_HAND_IN_MAX_FILES,
  HOMEWORK_PERMISSIONS,
  type HandIn,
} from '@usms/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { useCan } from '../../lib/bootstrap';
import { formatSize, resizePhoto, toBase64 } from '../../lib/files';
import { formatDate } from '../../lib/format';
import { useChildHandIn, useHandInAction } from './api';
import { dueLabel } from './dates';

/** Longest side of a photo after shrinking on the phone (keeps writing readable, files small). */
const PHOTO_PX = 2000;

/** A homework for a parent: its details and the child's hand-in (draft → Hand in). */
export function HandInDialog({
  studentId,
  firstName,
  homeworkId,
  onClose,
}: {
  studentId: string;
  firstName: string;
  homeworkId: string | null;
  onClose: () => void;
}) {
  const q = useChildHandIn(studentId, homeworkId);
  const title = q.data?.homework.title ?? 'Homework';

  return (
    <Dialog open={!!homeworkId} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={title}
        description={
          q.data
            ? `${q.data.homework.subjectName} · due ${dueLabel(q.data.homework.dueOn, q.data.today).toLowerCase()}`
            : undefined
        }
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data || !homeworkId ? (
          <Skeleton className="h-40" aria-busy />
        ) : (
          <div className="flex flex-col gap-4">
            {q.data.homework.details ? (
              <p className="whitespace-pre-line text-sm">{q.data.homework.details}</p>
            ) : null}
            {q.data.handIn?.status === 'handed_in' ? (
              <HandedIn handIn={q.data.handIn} />
            ) : (
              <Draft
                studentId={studentId}
                firstName={firstName}
                homeworkId={homeworkId}
                handIn={q.data.handIn}
                late={q.data.homework.dueOn < q.data.today}
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FileList({ handIn, onRemove }: { handIn: HandIn; onRemove?: (id: string) => void }) {
  if (!handIn.files.length) return null;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
      {handIn.files.map((f) => (
        <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
          {f.mime === 'application/pdf' ? (
            <FileText className="size-4 shrink-0 text-muted" aria-hidden />
          ) : (
            <ImageIcon className="size-4 shrink-0 text-muted" aria-hidden />
          )}
          <a
            href={f.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 truncate hover:underline"
          >
            {f.fileName}
          </a>
          <span className="shrink-0 text-xs text-muted">{formatSize(f.size)}</span>
          {onRemove ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${f.fileName}`}
              onClick={() => onRemove(f.id)}
            >
              <X />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function HandedIn({ handIn }: { handIn: HandIn }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={handIn.late ? 'warning' : 'success'}>
          {handIn.late ? 'Handed in late' : 'Handed in'}
        </Badge>
        <span className="text-muted">on {formatDate(handIn.handedInAt!.slice(0, 10))}</span>
      </p>
      {handIn.text ? <p className="whitespace-pre-line text-sm">{handIn.text}</p> : null}
      <FileList handIn={handIn} />
    </div>
  );
}

function Draft({
  studentId,
  firstName,
  homeworkId,
  handIn,
  late,
}: {
  studentId: string;
  firstName: string;
  homeworkId: string;
  handIn: HandIn | null;
  late: boolean;
}) {
  const canHandIn = useCan(HOMEWORK_PERMISSIONS.handIn);
  const act = useHandInAction(studentId, homeworkId);
  const [text, setText] = useState(handIn?.text ?? '');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => setText(handIn?.text ?? ''), [handIn?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!canHandIn) return null;
  const files = handIn?.files.length ?? 0;
  const dirty = (text.trim() || null) !== (handIn?.text ?? null);
  const fail = (e: Error) => setError(e.message);

  const saveText = () =>
    dirty ? act.mutateAsync({ kind: 'text', text: text.trim() || null }) : Promise.resolve();

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setError(null);
    setAdding(true);
    try {
      for (const file of Array.from(list).slice(0, HOMEWORK_HAND_IN_MAX_FILES - files)) {
        // Photos are shrunk and re-encoded on the phone (drops camera location data).
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const blob = isPdf ? file : await resizePhoto(file, PHOTO_PX, 0.85);
        if (blob.size > HOMEWORK_HAND_IN_MAX_BYTES)
          throw new Error(`${file.name} is larger than 10 MB.`);
        const name = isPdf ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
        await act.mutateAsync({ kind: 'add', fileName: name, file: await toBase64(blob) });
      }
    } catch (e) {
      fail(e as Error);
    } finally {
      setAdding(false);
      if (picker.current) picker.current.value = '';
    }
  };

  const handInNow = async () => {
    setError(null);
    try {
      await saveText();
      await act.mutateAsync({ kind: 'submit' });
      toast.success('Handed in', { description: `${firstName}'s homework is with the teacher.` });
    } catch (e) {
      fail(e as Error);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Field label={`${firstName}'s answer`} hint="Optional if you add photos or a PDF.">
        {(p) => (
          <textarea
            {...p}
            rows={4}
            maxLength={4000}
            className={inputClass}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => void saveText().catch(fail)}
          />
        )}
      </Field>
      {handIn ? (
        <FileList
          handIn={handIn}
          onRemove={(id) => act.mutate({ kind: 'remove', fileId: id }, { onError: fail })}
        />
      ) : null}
      <input
        ref={picker}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void addFiles(e.target.files)}
      />
      {files < HOMEWORK_HAND_IN_MAX_FILES ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          loading={adding}
          onClick={() => picker.current?.click()}
        >
          <Paperclip /> Add photos or a PDF
        </Button>
      ) : (
        <p className="text-xs text-muted">
          {HOMEWORK_HAND_IN_MAX_FILES} files is the most. Remove one to add another.
        </p>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <p className="text-xs text-muted">
          {late ? 'The due date has passed; it will show as Late. ' : ''}
          You can’t change it after handing in.
        </p>
        <Button
          type="button"
          variant="primary"
          loading={act.isPending && !adding}
          disabled={adding || (!text.trim() && !files)}
          onClick={() => void handInNow()}
        >
          Hand in
        </Button>
      </div>
    </div>
  );
}
