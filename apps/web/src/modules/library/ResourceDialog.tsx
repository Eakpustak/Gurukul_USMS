import { FileUp, Link2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  LIBRARY_CATEGORIES,
  LIBRARY_CATEGORY_LABEL,
  LIBRARY_MAX_BYTES,
  type LibraryCategory,
  type LibraryOptions,
  type LibraryResource,
} from '@usms/shared';
import {
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Switch,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../lib/api';
import { formatSize, resizePhoto, toBase64 } from '../../lib/files';
import { useLibraryAction } from './api';

interface Form {
  title: string;
  description: string;
  category: LibraryCategory;
  subjectId: string;
  schoolWide: boolean;
  classIds: string[];
  sectionIds: string[];
  kind: 'file' | 'link';
  url: string;
  viewOnly: boolean;
}

const fromResource = (r: LibraryResource | null): Form => ({
  title: r?.title ?? '',
  description: r?.description ?? '',
  category: r?.category ?? 'notes',
  subjectId: r?.subjectId ?? '',
  schoolWide: r?.schoolWide ?? false,
  classIds: r?.targets.filter((t) => !t.sectionId).map((t) => t.classId) ?? [],
  sectionIds: r?.targets.filter((t) => t.sectionId).map((t) => t.sectionId!) ?? [],
  kind: r?.kind ?? 'file',
  url: r?.url ?? '',
  viewOnly: r?.viewOnly ?? false,
});

/** Photos are shrunk and re-encoded (drops camera location data); PDFs go as they are. */
async function prepare(file: File) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const blob = isPdf ? file : await resizePhoto(file, 2400, 0.9);
  if (blob.size > LIBRARY_MAX_BYTES) throw new Error(`${file.name} is larger than 20 MB.`);
  const fileName = isPdf ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return { fileName, data: await toBase64(blob), size: blob.size };
}

/** Add material, or change one (`resource` given): details, audience, file / link, status. */
export function ResourceDialog({
  open,
  resource,
  options,
  onClose,
}: {
  open: boolean;
  resource: LibraryResource | null;
  options: LibraryOptions;
  onClose: () => void;
}) {
  const act = useLibraryAction();
  const [f, setF] = useState<Form>(() => fromResource(resource));
  const [file, setFile] = useState<{ fileName: string; data: string; size: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const anywhere = options.canAddAnywhere;

  useEffect(() => {
    if (!open) return;
    setF(fromResource(resource));
    setFile(null);
    setErrors({});
    setFormError(null);
  }, [open, resource?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'classIds' | 'sectionIds', id: string) =>
    setF((x) => ({
      ...x,
      [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id],
    }));

  /** Sections this user may choose for the chosen subject. */
  const eligible = (s: LibraryOptions['classes'][number]['sections'][number]) =>
    s.anySubject || (!!f.subjectId && s.subjectIds.includes(f.subjectId));
  const subjects = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of options.classes)
      for (const s of c.subjects)
        if (anywhere || c.sections.some((sec) => sec.anySubject || sec.subjectIds.includes(s.id)))
          seen.set(s.id, s.name);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [options, anywhere]);

  const fail = (err: Error) => {
    const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
      path?: string;
      message: string;
    }>;
    const fe = Object.fromEntries(
      list.map((x) => [
        String(x.path ?? '')
          .replace(/^\/?body[./]?/, '')
          .split(/[./]/)[0],
        x.message,
      ]),
    );
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };

  const audience = () => ({
    schoolWide: f.schoolWide,
    classIds: f.schoolWide ? [] : f.classIds,
    sectionIds: f.schoolWide ? [] : f.sectionIds,
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (f.title.trim().length < 3) fe.title = 'At least 3 characters';
    if (!f.schoolWide && !f.classIds.length && !f.sectionIds.length)
      fe.audience = anywhere
        ? 'Choose the whole school, or classes or sections'
        : 'Choose one or more of your sections';
    if (!resource && f.kind === 'file' && !file) fe.file = 'Choose a PDF or a photo';
    if (f.kind === 'link' && !f.url.startsWith('https://')) fe.url = 'Use a secure link (https://)';
    setErrors(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const common = {
        title: f.title,
        description: f.description.trim() || null,
        category: f.category,
        subjectId: f.subjectId || null,
        audience: audience(),
        viewOnly: f.viewOnly,
      };
      if (resource) {
        await act.mutateAsync({
          kind: 'update',
          id: resource.id,
          body: { ...common, ...(resource.kind === 'link' ? { url: f.url } : {}) },
        });
        if (file) await act.mutateAsync({ kind: 'file', id: resource.id, ...file });
        toast.success('Saved', { description: f.title });
      } else {
        await act.mutateAsync({
          kind: 'create',
          body: {
            ...common,
            ...(f.kind === 'file' ? { file: file! } : { url: f.url }),
          },
        });
        toast.success('Saved as a draft', { description: 'Publish it when it’s ready.' });
      }
      onClose();
    } catch (err) {
      fail(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const status = (kind: 'publish' | 'archive' | 'delete') =>
    act.mutate(
      { kind, id: resource!.id },
      {
        onSuccess: () => {
          toast.success(
            kind === 'publish' ? 'Published' : kind === 'archive' ? 'Archived' : 'Deleted',
            { description: resource!.title },
          );
          onClose();
        },
        onError: (e) => setFormError(e.message),
      },
    );

  const pick = async (list: FileList | null) => {
    const x = list?.[0];
    if (!x) return;
    try {
      setFile(await prepare(x));
      setErrors((e) => ({ ...e, file: '' }));
    } catch (err) {
      setErrors((e) => ({ ...e, file: (err as Error).message }));
    } finally {
      if (picker.current) picker.current.value = '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={resource ? 'Change material' : 'Add to the library'}
        description={
          resource
            ? resource.status === 'draft'
              ? 'A draft: only you and the office see it.'
              : resource.status === 'published'
                ? 'Published: staff and the chosen parents see it.'
                : 'Archived: parents no longer see it.'
            : 'Saved as a draft until you publish it.'
        }
      >
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Field label="Title" error={errors.title}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={150}
                placeholder="Chapter 4 notes: Fractions"
                value={f.title}
                onChange={(e) => set('title', e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kind" error={errors.category}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.category}
                  onChange={(e) => set('category', e.target.value as LibraryCategory)}
                >
                  {LIBRARY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {LIBRARY_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              label="Subject"
              hint={anywhere ? 'Optional' : 'Your subject, or none for your own class'}
              error={errors.subjectId}
            >
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.subjectId}
                  onChange={(e) => set('subjectId', e.target.value)}
                >
                  <option value="">No subject</option>
                  {subjects.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Who it’s for</legend>
            {anywhere ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={f.schoolWide}
                  onChange={(e) => set('schoolWide', e.target.checked)}
                />
                The whole school
              </label>
            ) : null}
            {!f.schoolWide ? (
              <div className="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-[10px] border border-border p-3">
                {options.classes.map((c) => {
                  const whole = f.classIds.includes(c.id);
                  const secs = c.sections.filter(eligible);
                  if (!anywhere && !secs.length) return null;
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-2">
                      <span className="w-24 shrink-0 text-sm">{c.label}</span>
                      {anywhere ? (
                        <Chip on={whole} onClick={() => toggle('classIds', c.id)}>
                          Whole class
                        </Chip>
                      ) : null}
                      {!whole
                        ? secs.map((s) => (
                            <Chip
                              key={s.id}
                              on={f.sectionIds.includes(s.id)}
                              onClick={() => toggle('sectionIds', s.id)}
                            >
                              {s.name}
                            </Chip>
                          ))
                        : null}
                    </div>
                  );
                })}
                {!anywhere && !options.classes.some((c) => c.sections.some(eligible)) ? (
                  <p className="text-sm text-muted">
                    Choose a subject you teach to see your sections.
                  </p>
                ) : null}
              </div>
            ) : null}
            {errors.audience ? (
              <p role="alert" className="text-sm text-danger">
                {errors.audience}
              </p>
            ) : null}
          </fieldset>

          {!resource ? (
            <div className="flex gap-2" role="radiogroup" aria-label="File or link">
              <Chip on={f.kind === 'file'} onClick={() => set('kind', 'file')}>
                <FileUp className="size-3.5" aria-hidden /> A file
              </Chip>
              <Chip on={f.kind === 'link'} onClick={() => set('kind', 'link')}>
                <Link2 className="size-3.5" aria-hidden /> A web link
              </Chip>
            </div>
          ) : null}
          {f.kind === 'link' ? (
            <Field label="Web link" hint="For example a video or an NCERT page" error={errors.url}>
              {(p) => (
                <Input
                  {...p}
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  maxLength={500}
                  value={f.url}
                  onChange={(e) => set('url', e.target.value)}
                />
              )}
            </Field>
          ) : (
            <div className="flex flex-col gap-1">
              <input
                ref={picker}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => void pick(e.target.files)}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" onClick={() => picker.current?.click()}>
                  <FileUp /> {resource ? 'Replace the file' : 'Choose a PDF or photo'}
                </Button>
                <span className="text-sm text-muted">
                  {file
                    ? `${file.fileName} · ${formatSize(file.size)}`
                    : resource?.file
                      ? `${resource.file.fileName} · ${formatSize(resource.file.size)}`
                      : 'PDF, JPG or PNG, up to 20 MB'}
                </span>
              </div>
              {errors.file ? (
                <p role="alert" className="text-sm text-danger">
                  {errors.file}
                </p>
              ) : null}
            </div>
          )}

          <Field label="Description" hint="Optional" error={errors.description}>
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={2000}
                className={inputClass}
                value={f.description}
                onChange={(e) => set('description', e.target.value)}
              />
            )}
          </Field>
          {f.kind === 'file' ? (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                View only
                <span className="block text-xs text-muted">
                  Parents can open it but not download it.
                </span>
              </span>
              <Switch checked={f.viewOnly} onCheckedChange={(v) => set('viewOnly', v)} />
            </label>
          ) : null}

          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <div className="flex gap-2">
              {resource?.status === 'draft' ? (
                <Button type="button" variant="ghost" onClick={() => status('delete')}>
                  Delete draft
                </Button>
              ) : null}
              {resource?.status === 'published' ? (
                <Button type="button" variant="ghost" onClick={() => status('archive')}>
                  Archive
                </Button>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={resource?.status === 'published' ? 'primary' : 'outline'}
                loading={busy}
              >
                {resource ? 'Save' : 'Save draft'}
              </Button>
              {resource && resource.status !== 'published' ? (
                <Button type="button" variant="primary" onClick={() => status('publish')}>
                  Publish
                </Button>
              ) : null}
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
        on
          ? 'border-brand/40 bg-brand/10 text-brand-text'
          : 'border-border text-muted hover:bg-surface-2',
      )}
    >
      {children}
    </button>
  );
}
