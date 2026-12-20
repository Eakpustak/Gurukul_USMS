import { Book, ImageUp, Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { LibraryTitleDetail, PhotoUpload } from '@usms/shared';
import { Button, cn, toast } from '@usms/ui';
import { resizePhoto, toBase64 } from '../../lib/files';
import { bookInfo, useBookActions } from './api';

export function Cover({ url, className }: { url: string | null; className?: string }) {
  const shape = cn('aspect-[2/3] shrink-0 rounded-md border border-border', className);
  return url ? (
    // The title is always beside it, so a screen reader needn't hear it twice.
    <img src={url} alt="" className={cn(shape, 'object-cover')} />
  ) : (
    <span aria-hidden className={cn(shape, 'grid place-items-center bg-surface-2 text-muted')}>
      <Book className="size-1/3" />
    </span>
  );
}

/** Choose a picture, or take one with a phone. Large photos are made smaller first. */
export function UploadCover({
  onPick,
  has,
  busy,
}: {
  onPick: (cover: PhotoUpload) => void;
  has: boolean;
  busy?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const small = await resizePhoto(f, 800);
      onPick({ fileName: f.name.slice(0, 200), file: await toBase64(small) });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        loading={busy}
        onClick={() => input.current?.click()}
      >
        <ImageUp aria-hidden /> {has ? 'Change cover' : 'Upload cover'}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Cover picture"
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </>
  );
}

/** The cover on the book's page: find it by ISBN, upload, change or remove. */
export function BookCover({ book }: { book: LibraryTitleDetail }) {
  const acts = useBookActions(book.id);
  const [finding, setFinding] = useState(false);
  const save = (c: PhotoUpload) =>
    acts.setCover.mutate(c, {
      onSuccess: () => toast.success('Cover saved'),
      onError: (e) => toast.error(e.message),
    });
  const find = async () => {
    setFinding(true);
    try {
      const r = await bookInfo(book.isbn!);
      if (r.cover) save({ fileName: r.cover.fileName, file: r.cover.file });
      else
        toast.error(
          r.status === 'unavailable'
            ? 'The book catalogue didn’t answer. Try again later, or upload a picture.'
            : 'No cover found for this ISBN. Upload a picture instead.',
        );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setFinding(false);
    }
  };
  return (
    <div className="flex items-end gap-3">
      <Cover url={book.coverUrl} className="w-24" />
      {book.canManage ? (
        <div className="flex flex-col items-start gap-2">
          {book.isbn && !book.coverUrl ? (
            <Button size="sm" variant="outline" loading={finding} onClick={() => void find()}>
              <Search aria-hidden /> Find cover
            </Button>
          ) : null}
          <UploadCover has={!!book.coverUrl} busy={acts.setCover.isPending} onPick={save} />
          {book.coverUrl ? (
            <Button
              size="sm"
              variant="ghost"
              loading={acts.removeCover.isPending}
              onClick={() =>
                acts.removeCover.mutate(undefined, {
                  onSuccess: () => toast.success('Cover removed'),
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              <X aria-hidden /> Remove cover
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
