import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useEffectEvent, useState, type FormEvent, type ReactNode } from 'react';
import {
  LIBRARY_COPY_SOURCES,
  LIBRARY_COPY_SOURCE_LABEL,
  LIBRARY_MAX_COPIES_AT_ONCE,
  formatPaise,
  normaliseIsbn,
  paiseToInput,
  parseRupees,
  todayIst,
  type LibraryBookInfo,
  type LibraryCopiesInput,
  type LibraryCopy,
  type LibraryCopySource,
  type LibrarySettings,
  type LibraryTitleDetail,
  type LibraryTitleInput,
  type PhotoUpload,
} from '@usms/shared';
import {
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
  FormActions,
  Select,
  DateInput,
} from '@usms/ui';
import { ApiError } from '../../lib/api';
import { ScanButton } from './ScanButton';
import { Cover, UploadCover } from './Cover';
import {
  bookInfo,
  useAddBook,
  useBookActions,
  useLibrarySettings,
  useSaveLibrarySettings,
} from './api';

type Errors = Record<string, string>;
const fieldErrors = (err: unknown): Errors => {
  const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
    path?: string;
    message: string;
  }>;
  const out: Errors = Object.fromEntries(
    list.map((e) => [
      String(e.path ?? '')
        .replace(/^\/?body[./]?/, '')
        .replace(/^copies[./]/, ''),
      e.message,
    ]),
  );
  return Object.keys(out).length ? out : { form: (err as Error).message };
};

function FormDialog(p: {
  title: string;
  description?: string;
  onClose: () => void;
  onSubmit: () => void;
  pending: boolean;
  error?: string;
  submit: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    p.onSubmit();
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : p.onClose())}>
      <DialogContent
        className={p.wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
        title={p.title}
        description={p.description}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {p.children}
          {p.error ? (
            <p role="alert" className="text-sm text-danger">
              {p.error}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="outline" onClick={p.onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={p.pending}>
              {p.submit}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Text = Record<string, string>;
const useText = (init: Text) => {
  const [v, setV] = useState<Text>(init);
  return [v, (k: string) => (x: string) => setV((s) => ({ ...s, [k]: x }))] as const;
};

function TextField(p: {
  k: string;
  label: string;
  v: Text;
  set: (k: string) => (x: string) => void;
  errors: Errors;
  max?: number;
  hint?: string;
  type?: string;
  autoFocus?: boolean;
  inputMode?: 'numeric' | 'decimal';
}) {
  return (
    <Field label={p.label} hint={p.hint} error={p.errors[p.k]}>
      {(f) => (
        <Input
          {...f}
          type={p.type}
          inputMode={p.inputMode}
          autoFocus={p.autoFocus}
          maxLength={p.max}
          value={p.v[p.k] ?? ''}
          onChange={(e) => p.set(p.k)(e.target.value)}
        />
      )}
    </Field>
  );
}

function AcquiredOn(p: { v: Text; set: (k: string) => (x: string) => void; errors: Errors }) {
  return (
    <Field label="Acquired on" error={p.errors.acquiredOn}>
      {(f) => <DateInput {...f} value={p.v.acquiredOn ?? ''} onChange={p.set('acquiredOn')} />}
    </Field>
  );
}

const bookText = (b?: LibraryTitleDetail): Text => ({
  title: b?.title ?? '',
  authors: b?.authors ?? '',
  publisher: b?.publisher ?? '',
  edition: b?.edition ?? '',
  year: b?.year ? String(b.year) : '',
  isbn: b?.isbn ?? '',
  language: b?.language ?? '',
  subject: b?.subject ?? '',
  callNumber: b?.callNumber ?? '',
  notes: b?.notes ?? '',
});
const bookBody = (v: Text): LibraryTitleInput => ({
  title: v.title ?? '',
  authors: v.authors,
  publisher: v.publisher,
  edition: v.edition,
  year: v.year?.trim() ? Number(v.year) : null,
  isbn: v.isbn,
  language: v.language,
  subject: v.subject,
  callNumber: v.callNumber,
  notes: v.notes,
});

/** First in the form, so a scanner can be used as soon as it opens. */
function IsbnField({
  v,
  set,
  errors,
}: {
  v: Text;
  set: (k: string) => (x: string) => void;
  errors: Errors;
}) {
  return (
    <Field
      label="ISBN"
      hint="Scan the barcode on the back of the book, or type it. Leave empty if it has none."
      error={errors.isbn}
    >
      {(f) => (
        <div className="flex gap-2">
          <Input
            {...f}
            autoFocus
            autoComplete="off"
            maxLength={20}
            value={v.isbn ?? ''}
            onChange={(e) => set('isbn')(e.target.value)}
            // A scanner ends with Enter; the rest of the form isn't filled in yet.
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
          <ScanButton
            onCode={(code) => {
              if (normaliseIsbn(code)) set('isbn')(code);
              else
                toast.error(
                  'That barcode isn’t an ISBN. Scan the one that starts with 978 or 979.',
                );
            }}
          />
        </div>
      )}
    </Field>
  );
}

function BookFields({
  v,
  set,
  errors,
  below,
}: {
  /** Shown under the ISBN. */
  below?: ReactNode;
  v: Text;
  set: (k: string) => (x: string) => void;
  errors: Errors;
}) {
  const f = { v, set, errors };
  return (
    <>
      <IsbnField {...f} />
      {below}
      <TextField k="title" label="Title" max={200} {...f} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField k="authors" label="Author(s)" max={200} {...f} />
        <TextField k="publisher" label="Publisher" max={120} {...f} />
        <TextField k="subject" label="Subject" max={60} hint="e.g. Science, Hindi stories" {...f} />
        <div className="grid grid-cols-2 gap-4">
          <TextField k="year" label="Year" max={4} inputMode="numeric" {...f} />
          <TextField k="edition" label="Edition" max={40} {...f} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField k="language" label="Language" max={40} {...f} />
          <TextField k="callNumber" label="Call no." max={30} {...f} />
        </div>
      </div>
    </>
  );
}

const copiesText = (next?: number): Text => ({
  count: '1',
  firstAccessionNo: next ? String(next) : '',
  shelf: '',
  price: '',
  acquiredOn: todayIst(),
  source: 'purchase',
  sourceName: '',
  billNo: '',
});
function copiesBody(v: Text): LibraryCopiesInput | Errors {
  const price = v.price?.trim() ? parseRupees(v.price) : null;
  if (v.price?.trim() && price === null)
    return { pricePaise: 'Enter an amount like 250 or 250.50' };
  return {
    count: Number(v.count) || 0,
    firstAccessionNo: v.firstAccessionNo?.trim() ? Number(v.firstAccessionNo) : null,
    shelf: v.shelf,
    pricePaise: price,
    acquiredOn: v.acquiredOn || null,
    source: v.source as LibraryCopySource,
    sourceName: v.sourceName,
    billNo: v.billNo,
  };
}

function CopyFields({
  v,
  set,
  errors,
  next,
}: {
  v: Text;
  set: (k: string) => (x: string) => void;
  errors: Errors;
  next: number;
}) {
  const f = { v, set, errors };
  const count = Number(v.count) || 0;
  const first = Number(v.firstAccessionNo) || next;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          k="count"
          label="Copies"
          type="number"
          inputMode="numeric"
          hint={`Up to ${LIBRARY_MAX_COPIES_AT_ONCE}`}
          {...f}
        />
        <TextField
          k="firstAccessionNo"
          label="First accession no."
          inputMode="numeric"
          hint={count > 1 ? `Copies get ${first}–${first + count - 1}` : `Next free: ${next}`}
          {...f}
        />
        <TextField k="shelf" label="Shelf" max={40} {...f} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          k="price"
          label="Price of one (₹)"
          inputMode="decimal"
          hint="Charged if lost"
          {...f}
          errors={{ ...errors, price: errors.pricePaise ?? '' }}
        />
        <AcquiredOn {...f} />
        <Field label="Source" error={errors.source}>
          {(p) => (
            <Select {...p} value={v.source} onChange={(e) => set('source')(e.target.value)}>
              {LIBRARY_COPY_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {LIBRARY_COPY_SOURCE_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          k="sourceName"
          label={v.source === 'donation' ? 'Donated by' : 'Bought from'}
          max={120}
          {...f}
        />
        <TextField k="billNo" label="Bill no." max={40} {...f} />
      </div>
    </>
  );
}

type Info = LibraryBookInfo | 'looking' | 'failed';

/** What the look-up by ISBN found. */
function InfoNote({ info }: { info: Info | null }) {
  let text: ReactNode = null;
  if (info === 'looking') text = 'Looking up the book…';
  else if (info === 'failed' || (info && !info.existing && info.status === 'unavailable'))
    text = 'The book catalogue didn’t answer. Please fill in the details.';
  else if (info?.existing)
    text = (
      <>
        You already have this book:{' '}
        <Link
          to={`/library-books/${info.existing.id}` as string}
          className="font-medium text-text underline"
        >
          {info.existing.title}
        </Link>
        . Open it and click Add copies.
      </>
    );
  else if (info?.status === 'found')
    text = 'Found it. Check the details below before you add the book.';
  else if (info) text = 'No details found for this ISBN. Please fill them in.';
  return (
    <p role="status" className="-mt-2 text-sm text-muted empty:hidden">
      {text}
    </p>
  );
}

export function AddBookDialog({
  nextAccessionNo,
  onClose,
  onAdded,
}: {
  nextAccessionNo: number;
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const add = useAddBook();
  const [v, set] = useText({ ...bookText(), ...copiesText(nextAccessionNo) });
  const [errors, setErrors] = useState<Errors>({});
  const [cover, setCover] = useState<(PhotoUpload & { mime: string }) | null>(null);
  const [answer, setAnswer] = useState<{ isbn: string; info: Info } | null>(null);
  const isbn = normaliseIsbn(v.isbn ?? '');
  const info = answer && answer.isbn === isbn ? answer.info : null;

  const answered = useEffectEvent((r: LibraryBookInfo) => {
    if (r.existing) return;
    // Only empty boxes: what the librarian typed stays.
    for (const k of ['title', 'authors', 'publisher', 'year'] as const)
      if (r[k] && !v[k]?.trim()) set(k)(String(r[k]));
    if (r.cover && !cover) setCover(r.cover);
  });
  // A moment after a whole ISBN is in the box, scanned or typed. A later ISBN drops this answer.
  useEffect(() => {
    if (!isbn) return;
    let stale = false;
    const id = setTimeout(() => {
      setAnswer({ isbn, info: 'looking' });
      bookInfo(isbn).then(
        (r) => {
          if (stale) return;
          setAnswer({ isbn, info: r });
          answered(r);
        },
        () => {
          if (!stale) setAnswer({ isbn, info: 'failed' });
        },
      );
    }, 400);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [isbn]);

  const save = () => {
    const copies = copiesBody(v);
    if (!('count' in copies)) return setErrors(copies as Errors);
    add.mutate(
      {
        ...bookBody(v),
        copies: copies as LibraryCopiesInput,
        cover: cover ? { fileName: cover.fileName, file: cover.file } : undefined,
      },
      {
        onSuccess: (b) => {
          toast.success(`${b.title} added with ${b.copies} ${b.copies === 1 ? 'copy' : 'copies'}`);
          if (b.coverFailed) toast.error('The cover wasn’t saved. Add it on the book’s page.');
          onAdded(b.id);
        },
        onError: (e) => setErrors(fieldErrors(e)),
      },
    );
  };
  return (
    <FormDialog
      wide
      title="Add a book"
      description="The book once, then its copies. Each copy gets its own accession number."
      onClose={onClose}
      onSubmit={save}
      pending={add.isPending}
      error={errors.form}
      submit="Add book"
    >
      <BookFields v={v} set={set} errors={errors} below={<InfoNote info={info} />} />
      <div className="flex items-end gap-3">
        <Cover url={cover ? `data:${cover.mime};base64,${cover.file}` : null} className="w-20" />
        <div className="flex flex-col items-start gap-2">
          <UploadCover has={!!cover} onPick={(c) => setCover({ ...c, mime: 'image/jpeg' })} />
          {cover ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setCover(null)}>
              <X aria-hidden /> Remove cover
            </Button>
          ) : null}
        </div>
      </div>
      <h3 className="mt-2 text-xs font-medium uppercase tracking-wide text-muted">Copies</h3>
      <CopyFields v={v} set={set} errors={errors} next={nextAccessionNo} />
    </FormDialog>
  );
}

export function EditBookDialog({
  book,
  onClose,
}: {
  book: LibraryTitleDetail;
  onClose: () => void;
}) {
  const acts = useBookActions(book.id);
  const [v, set] = useText(bookText(book));
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog
      wide
      title="Change book details"
      onClose={onClose}
      onSubmit={() =>
        acts.update.mutate(bookBody(v), {
          onSuccess: () => {
            toast.success('Saved');
            onClose();
          },
          onError: (e) => setErrors(fieldErrors(e)),
        })
      }
      pending={acts.update.isPending}
      error={errors.form}
      submit="Save"
    >
      <BookFields v={v} set={set} errors={errors} />
      <TextField k="notes" label="Notes" max={500} v={v} set={set} errors={errors} />
    </FormDialog>
  );
}

export function AddCopiesDialog({
  book,
  nextAccessionNo,
  onClose,
}: {
  book: LibraryTitleDetail;
  nextAccessionNo: number;
  onClose: () => void;
}) {
  const acts = useBookActions(book.id);
  const last = book.copyList.at(-1);
  const [v, set] = useText({
    ...copiesText(),
    shelf: last?.shelf ?? '',
    price: last?.pricePaise != null ? paiseToInput(last.pricePaise) : '',
  });
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog
      wide
      title={`Add copies of ${book.title}`}
      onClose={onClose}
      onSubmit={() => {
        const body = copiesBody(v);
        if (!('count' in body)) return setErrors(body as Errors);
        acts.addCopies.mutate(body as LibraryCopiesInput, {
          onSuccess: () => {
            toast.success('Copies added');
            onClose();
          },
          onError: (e) => setErrors(fieldErrors(e)),
        });
      }}
      pending={acts.addCopies.isPending}
      error={errors.form}
      submit="Add copies"
    >
      <CopyFields v={v} set={set} errors={errors} next={nextAccessionNo} />
    </FormDialog>
  );
}

export function EditCopyDialog({
  titleId,
  copy,
  onClose,
}: {
  titleId: string;
  copy: LibraryCopy;
  onClose: () => void;
}) {
  const acts = useBookActions(titleId);
  const [v, set] = useText({
    shelf: copy.shelf ?? '',
    price: copy.pricePaise != null ? paiseToInput(copy.pricePaise) : '',
    acquiredOn: copy.acquiredOn ?? '',
    source: copy.source,
    sourceName: copy.sourceName ?? '',
    billNo: copy.billNo ?? '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const f = { v, set, errors };
  return (
    <FormDialog
      title={`Copy ${copy.accessionNo}`}
      onClose={onClose}
      onSubmit={() => {
        const price = v.price?.trim() ? parseRupees(v.price) : null;
        if (v.price?.trim() && price === null)
          return setErrors({ price: 'Enter an amount like 250 or 250.50' });
        acts.updateCopy.mutate(
          {
            copyId: copy.id,
            body: {
              shelf: v.shelf,
              pricePaise: price,
              acquiredOn: v.acquiredOn || null,
              source: v.source as LibraryCopySource,
              sourceName: v.sourceName,
              billNo: v.billNo,
            },
          },
          {
            onSuccess: () => {
              toast.success('Saved');
              onClose();
            },
            onError: (e) => setErrors(fieldErrors(e)),
          },
        );
      }}
      pending={acts.updateCopy.isPending}
      error={errors.form}
      submit="Save"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField k="shelf" label="Shelf" max={40} autoFocus {...f} />
        <TextField k="price" label="Price (₹)" inputMode="decimal" {...f} />
        <AcquiredOn {...f} />
        <Field label="Source">
          {(p) => (
            <Select {...p} value={v.source} onChange={(e) => set('source')(e.target.value)}>
              {LIBRARY_COPY_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {LIBRARY_COPY_SOURCE_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField
          k="sourceName"
          label={v.source === 'donation' ? 'Donated by' : 'Bought from'}
          max={120}
          {...f}
        />
        <TextField k="billNo" label="Bill no." max={40} {...f} />
      </div>
    </FormDialog>
  );
}

export function WithdrawDialog({
  titleId,
  copy,
  onClose,
}: {
  titleId: string;
  copy: LibraryCopy;
  onClose: () => void;
}) {
  const acts = useBookActions(titleId);
  const [v, set] = useText({ reason: '' });
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog
      title={`Withdraw copy ${copy.accessionNo}?`}
      description="It leaves the stock but stays in the register with your reason."
      onClose={onClose}
      onSubmit={() =>
        acts.withdraw.mutate(
          { copyId: copy.id, reason: v.reason ?? '' },
          {
            onSuccess: () => {
              toast.success(`Copy ${copy.accessionNo} withdrawn`);
              onClose();
            },
            onError: (e) => setErrors(fieldErrors(e)),
          },
        )
      }
      pending={acts.withdraw.isPending}
      error={errors.form}
      submit="Withdraw"
    >
      <TextField
        k="reason"
        label="Why?"
        hint="e.g. Pages torn out, old syllabus"
        max={200}
        autoFocus
        v={v}
        set={set}
        errors={errors}
      />
    </FormDialog>
  );
}

/** Loan rules: everyone with the catalogue sees them; the principal changes them (§13 (1)). */
export function LoanRulesDialog({ onClose }: { onClose: () => void }) {
  const q = useLibrarySettings();
  if (!q.data)
    return (
      <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
        <DialogContent className="sm:max-w-lg" title="Loan rules">
          <p className="text-sm text-muted">{q.isError ? q.error.message : 'Loading…'}</p>
        </DialogContent>
      </Dialog>
    );
  return <LoanRulesForm s={q.data} onClose={onClose} />;
}

function LoanRulesForm({
  s,
  onClose,
}: {
  s: LibrarySettings & { canManage: boolean };
  onClose: () => void;
}) {
  const save = useSaveLibrarySettings();
  const [v, set] = useText({
    studentBooks: String(s.studentBooks),
    studentDays: String(s.studentDays),
    staffBooks: String(s.staffBooks),
    staffDays: String(s.staffDays),
    maxRenewals: String(s.maxRenewals),
    fine: paiseToInput(s.finePerDayPaise),
    cap: s.fineCapPaise != null ? paiseToInput(s.fineCapPaise) : '',
    lost: s.lostAmountPaise != null ? paiseToInput(s.lostAmountPaise) : '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const f = { v, set, errors, type: 'number', inputMode: 'numeric' as const };
  if (!s.canManage)
    return (
      <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
        <DialogContent
          className="sm:max-w-lg"
          title="Loan rules"
          description="Set by the principal."
        >
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <dt className="text-muted">Students</dt>
            <dd>
              {s.studentBooks} books for {s.studentDays} days
            </dd>
            <dt className="text-muted">Staff</dt>
            <dd>
              {s.staffBooks} books for {s.staffDays} days
            </dd>
            <dt className="text-muted">Renewals</dt>
            <dd>{s.maxRenewals ? `${s.maxRenewals} per book` : 'None'}</dd>
            <dt className="text-muted">Late fine</dt>
            <dd>
              {s.finePerDayPaise
                ? `${formatPaise(s.finePerDayPaise)} a day, up to the book’s price`
                : 'None'}
            </dd>
          </dl>
        </DialogContent>
      </Dialog>
    );
  return (
    <FormDialog
      title="Loan rules"
      description="How many books at once and for how many days. A due date on a holiday moves to the next school day."
      onClose={onClose}
      onSubmit={() =>
        save.mutate(
          {
            studentBooks: Number(v.studentBooks),
            studentDays: Number(v.studentDays),
            staffBooks: Number(v.staffBooks),
            staffDays: Number(v.staffDays),
            maxRenewals: Number(v.maxRenewals),
            finePerDayPaise: parseRupees(v.fine || '0') ?? -1,
            fineCapPaise: v.cap?.trim() ? (parseRupees(v.cap) ?? -1) : null,
            lostAmountPaise: v.lost?.trim() ? (parseRupees(v.lost) ?? -1) : null,
          },
          {
            onSuccess: () => {
              toast.success('Loan rules saved');
              onClose();
            },
            onError: (e) => setErrors(fieldErrors(e)),
          },
        )
      }
      pending={save.isPending}
      error={errors.form}
      submit="Save"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField k="studentBooks" label="Students: books at once" {...f} />
        <TextField k="studentDays" label="Students: days" {...f} />
        <TextField k="staffBooks" label="Staff: books at once" {...f} />
        <TextField k="staffDays" label="Staff: days" {...f} />
        <TextField k="maxRenewals" label="Renewals per book" hint="0 = no renewals" {...f} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          k="fine"
          label="Late fine a day (₹)"
          inputMode="decimal"
          hint="0 = no fines; staff are never fined"
          v={v}
          set={set}
          errors={{ ...errors, fine: errors.finePerDayPaise ?? '' }}
        />
        <TextField
          k="cap"
          label="Fine cap (₹)"
          inputMode="decimal"
          hint="When the copy has no price"
          v={v}
          set={set}
          errors={{ ...errors, cap: errors.fineCapPaise ?? '' }}
        />
        <TextField
          k="lost"
          label="Lost book amount (₹)"
          inputMode="decimal"
          hint="When the copy has no price"
          v={v}
          set={set}
          errors={{ ...errors, lost: errors.lostAmountPaise ?? '' }}
        />
      </div>
    </FormDialog>
  );
}
