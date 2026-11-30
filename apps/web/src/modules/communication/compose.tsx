import { useState, type FormEvent } from 'react';
import {
  NOTICE_AUDIENCES,
  NOTICE_AUDIENCE_LABEL,
  NOTICE_BODY_MAX,
  NOTICE_TITLE_MAX,
  todayIst,
  type Notice,
  type NoticeAudience,
} from '@usms/shared';
import { Button, Dialog, DialogContent, Field, Input, Switch, inputClass, toast } from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { useCreateNotice, useNoticeAudiences, useUpdateNotice } from './api';

type Errors = Partial<
  Record<'title' | 'body' | 'audienceRoles' | 'audienceSections' | 'expiresOn', string>
>;

/** Server field errors (`{ errors: [{ path, message }] }`) → per-field messages. */
function fieldErrors(err: unknown): Errors {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message?: string }>;
  const out: Errors = {};
  for (const e of list) {
    const key = e.path?.split('.')[0] as keyof Errors | undefined;
    if (key && e.message && !out[key]) out[key] = e.message;
  }
  return out;
}

/**
 * Write a new notice, or edit a draft (`notice` given). Published notices are edited from the
 * notice page (pin, last day) — their text is locked.
 */
export function NoticeDialog({
  open,
  onClose,
  notice,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  notice?: Notice;
  onSaved?: (id: string) => void;
}) {
  const audiences = useNoticeAudiences(open);
  const create = useCreateNotice();
  const update = useUpdateNotice(notice?.id ?? '');
  const [title, setTitle] = useState(notice?.title ?? '');
  const [body, setBody] = useState(notice?.body ?? '');
  const [audience, setAudience] = useState<NoticeAudience>(notice?.audience ?? 'all');
  const [roles, setRoles] = useState<string[]>(notice?.audienceRoles ?? []);
  const [sections, setSections] = useState<string[]>(notice?.audienceSections ?? []);
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [expiresOn, setExpiresOn] = useState(notice?.expiresOn ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const busy = create.isPending || update.isPending;

  const close = () => {
    setErrors({});
    setProblem(null);
    onClose();
  };

  const toggleRole = (key: string) =>
    setRoles((r) => (r.includes(key) ? r.filter((k) => k !== key) : [...r, key]));
  const toggleSections = (ids: string[], on: boolean) =>
    setSections((cur) =>
      on ? [...new Set([...cur, ...ids])] : cur.filter((x) => !ids.includes(x)),
    );

  const submit = (publish: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    const local: Errors = {};
    if (!title.trim()) local.title = 'Give the notice a title';
    if (!body.trim()) local.body = 'Write the notice';
    if (audience === 'roles' && !roles.length) local.audienceRoles = 'Choose at least one role';
    if (audience === 'sections' && !sections.length)
      local.audienceSections = 'Choose at least one class or section';
    if (publish && expiresOn && expiresOn < todayIst())
      local.expiresOn = "The last day can't be in the past.";
    setErrors(local);
    setProblem(null);
    if (Object.keys(local).length) return;

    const fields = {
      title,
      body,
      audience,
      audienceRoles: audience === 'roles' ? roles : [],
      audienceSections: audience === 'sections' ? sections : [],
      pinned,
      expiresOn: expiresOn || null,
    };
    const onError = (err: Error) => {
      const fe = fieldErrors(err);
      setErrors(fe);
      if (!Object.keys(fe).length) setProblem(err.message);
    };
    const done = (id: string, published: boolean) => {
      toast.success(published ? 'Notice published' : 'Draft saved', {
        description: published ? 'Everyone it is for has been told in the bell.' : undefined,
      });
      close();
      onSaved?.(id);
    };

    if (!notice) {
      create.mutate({ ...fields, publish }, { onSuccess: (n) => done(n.id, publish), onError });
      return;
    }
    update.mutate(fields, {
      onSuccess: () => {
        if (!publish) return done(notice.id, false);
        // Publishing an edited draft: save first, then publish (the server checks both).
        unwrap(api.POST('/api/v1/notices/{id}/publish', { params: { path: { id: notice.id } } }))
          .then(() => done(notice.id, true))
          .catch(onError);
      },
      onError,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title={notice ? 'Edit draft' : 'New notice'}
        description="Once published, the text can't change, so everyone's read receipt refers to the same notice."
        className="max-w-xl"
        variant="sheet"
      >
        <form onSubmit={submit(true)} className="flex flex-col gap-4" noValidate>
          <Field label="Title" error={errors.title}>
            {(p) => (
              <Input
                {...p}
                value={title}
                maxLength={NOTICE_TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Staff meeting on Friday"
                autoFocus
              />
            )}
          </Field>
          <Field
            label="Notice"
            error={errors.body}
            trailing={
              <span className="tabular text-xs text-muted">
                {body.length}/{NOTICE_BODY_MAX}
              </span>
            }
          >
            {(p) => (
              <textarea
                {...p}
                value={body}
                maxLength={NOTICE_BODY_MAX}
                onChange={(e) => setBody(e.target.value)}
                rows={7}
                className={`${inputClass} h-auto min-h-36 py-2 leading-relaxed`}
              />
            )}
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[0.929rem] font-medium">Who is it for?</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Audience">
              {NOTICE_AUDIENCES.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={audience === key}
                  onClick={() => setAudience(key)}
                  className={`min-h-10 rounded-[var(--radius-input)] border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                    audience === key
                      ? 'border-brand bg-brand/10 font-medium text-text'
                      : 'border-border text-muted hover:text-text'
                  }`}
                >
                  {NOTICE_AUDIENCE_LABEL[key]}
                </button>
              ))}
            </div>
            {audience === 'roles' ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-2">
                  {audiences.data?.roles.map((r) => (
                    <label
                      key={r.key}
                      className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm has-[:checked]:border-brand has-[:focus-visible]:shadow-focus"
                    >
                      <input
                        type="checkbox"
                        checked={roles.includes(r.key)}
                        onChange={() => toggleRole(r.key)}
                        className="size-4 accent-[var(--color-brand)]"
                      />
                      {r.name}
                    </label>
                  )) ?? <span className="text-sm text-muted">Loading roles…</span>}
                </div>
                {errors.audienceRoles ? (
                  <p className="text-[0.929rem] text-danger" role="alert">
                    {errors.audienceRoles}
                  </p>
                ) : null}
              </div>
            ) : audience === 'sections' ? (
              <div className="flex flex-col gap-2">
                {audiences.data ? (
                  audiences.data.classes.length ? (
                    audiences.data.classes.map((c) => {
                      const ids = c.sections.map((x) => x.id);
                      const all = ids.every((id) => sections.includes(id));
                      return (
                        <div key={c.classLabel} className="flex flex-wrap items-center gap-2">
                          <label className="flex min-h-10 min-w-28 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm font-medium has-[:checked]:border-brand has-[:focus-visible]:shadow-focus">
                            <input
                              type="checkbox"
                              checked={all}
                              onChange={() => toggleSections(ids, !all)}
                              className="size-4 accent-[var(--color-brand)]"
                            />
                            {c.classLabel}
                          </label>
                          {c.sections.length > 1
                            ? c.sections.map((x) => (
                                <label
                                  key={x.id}
                                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm has-[:checked]:border-brand has-[:focus-visible]:shadow-focus"
                                >
                                  <input
                                    type="checkbox"
                                    checked={sections.includes(x.id)}
                                    onChange={(e) => toggleSections([x.id], e.target.checked)}
                                    className="size-4 accent-[var(--color-brand)]"
                                    aria-label={`${c.classLabel} section ${x.name}`}
                                  />
                                  {x.name}
                                </label>
                              ))
                            : null}
                        </div>
                      );
                    })
                  ) : (
                    <span className="text-sm text-muted">
                      No classes in the current academic year yet.
                    </span>
                  )
                ) : (
                  <span className="text-sm text-muted">Loading classes…</span>
                )}
                <p className="text-[0.929rem] text-muted">
                  Parents with the parent app whose child is in these sections now.
                </p>
                {errors.audienceSections ? (
                  <p className="text-[0.929rem] text-danger" role="alert">
                    {errors.audienceSections}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-[0.929rem] text-muted">
                {audience === 'parents'
                  ? 'Every parent with the parent app.'
                  : 'Every staff member with a login who can read notices (not parents).'}
              </p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Last day shown"
              hint="Optional. It leaves “For you” after this day."
              error={errors.expiresOn}
            >
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={todayIst()}
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                />
              )}
            </Field>
            <label className="flex items-center justify-between gap-3 self-start rounded-[var(--radius-input)] border border-border px-3 py-2 sm:mt-6">
              <span className="flex flex-col">
                <span className="text-sm font-medium">Pin to top</span>
                <span className="text-xs text-muted">Stays above newer notices</span>
              </span>
              <Switch checked={pinned} onCheckedChange={setPinned} aria-label="Pin to top" />
            </label>
          </div>

          {problem ? (
            <p className="text-sm text-danger" role="alert">
              {problem}
            </p>
          ) : null}

          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={submit(false)} disabled={busy}>
              Save draft
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Publish
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
