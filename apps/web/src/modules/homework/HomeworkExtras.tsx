import { FileText, ImageIcon, Lock, LockOpen, Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { HOMEWORK_HAND_IN_MAX_BYTES, HOMEWORK_MAX_FILES, type Homework } from '@usms/shared';
import { Button, toast } from '@usms/ui';
import { formatSize, resizePhoto, toBase64 } from '../../lib/files';
import { useHomeworkChange } from './api';
import { LibraryLinks } from './LibraryLinks';

/** In the editor of an existing homework: the teacher's attachments and close / reopen (slice 3). */
export function Extras({ homework }: { homework: Homework }) {
  const change = useHomeworkChange(homework.id);
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = !!homework.closedAt;

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setAdding(true);
    setError(null);
    try {
      for (const file of Array.from(list).slice(0, HOMEWORK_MAX_FILES - homework.files.length)) {
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const blob = isPdf ? file : await resizePhoto(file, 2000, 0.85);
        if (blob.size > HOMEWORK_HAND_IN_MAX_BYTES)
          throw new Error(`${file.name} is larger than 10 MB.`);
        const name = isPdf ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
        await change.mutateAsync({ kind: 'add', fileName: name, file: await toBase64(blob) });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
      if (picker.current) picker.current.value = '';
    }
  };

  const toggle = () =>
    change.mutate(
      { kind: closed ? 'reopen' : 'close' },
      {
        onSuccess: () =>
          toast.success(closed ? 'Reopened to hand-ins' : 'Closed to hand-ins', {
            description: homework.title,
          }),
        onError: (e) => setError(e.message),
      },
    );

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Attachments</span>
        {homework.files.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
            {homework.files.map((f) => (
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
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${f.fileName}`}
                  onClick={() =>
                    change.mutate(
                      { kind: 'remove', fileId: f.id },
                      { onError: (e) => setError(e.message) },
                    )
                  }
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">A worksheet or a photo of the board, for parents.</p>
        )}
        <input
          ref={picker}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void add(e.target.files)}
        />
        {homework.files.length < HOMEWORK_MAX_FILES ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            loading={adding}
            onClick={() => picker.current?.click()}
          >
            <Paperclip /> Attach a file
          </Button>
        ) : null}
      </div>
      <LibraryLinks homework={homework} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {closed
            ? 'Closed: parents can’t hand in or redo it.'
            : 'Close it when you no longer want hand-ins. You can reopen it.'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={change.isPending && !adding}
          onClick={toggle}
        >
          {closed ? <LockOpen /> : <Lock />} {closed ? 'Reopen' : 'Close to hand-ins'}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
