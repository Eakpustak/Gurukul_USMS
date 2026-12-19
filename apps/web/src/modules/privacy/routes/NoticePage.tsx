import { Plus, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  PRIVACY_PERMISSIONS as P,
  PrivacyNoticeInputSchema,
  type PrivacyNotice,
  type PrivacyPurpose,
} from '@usms/shared';
import { cn, Button, Card, ErrorState, Field, Input, Skeleton, inputClass, toast } from '@usms/ui';
import { useBootstrap, useCan } from '../../../lib/bootstrap';
import { PrintLetterhead } from '../../../lib/SchoolLogo';
import { formatIst } from '../../../lib/format';
import { useNotices, usePublishNotice } from '../api';
import { PrivacyTabs } from './PrivacyTabs';
import { printPage } from '../../../lib/documents';

/** A start to edit, not legal advice: a lawyer reviews the school's own wording. */
const starterBody = (school: string) =>
  `${school} keeps information about your child so that we can teach them, keep them safe and reach you.

What we keep: your child's name, date of birth, class, photo, attendance, marks, fees, and any health details you give us; and your name, mobile number and email.

Who can see it: only the staff who need it for their work. We don't sell it or use it for advertising.

How long we keep it: while your child is at the school, and afterwards only as long as the law or the school's records need it.

Your choices: below you can say yes or no to each extra use. Saying no doesn't affect your child's place at the school. You can change your answer at any time.

Your rights: you can ask the school office for a copy of your child's information, ask us to correct it, or ask us to erase it after your child has left.

Questions or complaints: [name, mobile number and email of the person at the school].`;
const starterPurposes = (): PrivacyPurpose[] => [
  {
    key: crypto.randomUUID(),
    title: 'Photos on the school’s website and social media',
    detail: 'We may publish photos or videos of school events in which your child can be seen.',
  },
  {
    key: crypto.randomUUID(),
    title: 'Photos in printed school material',
    detail: 'We may use photos of your child in the school magazine, posters and brochures.',
  },
];

/** The notice parents read, and the purposes they say yes or no to (privacy.md §4). */
export default function NoticePage() {
  const q = useNotices();
  const canPublish = useCan(P.notice);
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <PrintLetterhead />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Privacy notice</h1>
          <p className="text-sm text-muted">
            What the school tells parents about their child’s information, and what it asks them to
            agree to.
          </p>
        </div>
        {q.data && !editing ? (
          <div className="flex gap-2 print:hidden">
            {q.data.current ? (
              <Button variant="outline" onClick={printPage}>
                <Printer aria-hidden /> Print as a form
              </Button>
            ) : null}
            {canPublish ? (
              <Button variant="primary" onClick={() => setEditing(true)}>
                {q.data.current ? 'Write a new version' : 'Write the notice'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="print:hidden">
        <PrivacyTabs />
      </div>
      {q.isError ? (
        <Card>
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        </Card>
      ) : !q.data ? (
        <Skeleton className="h-64" />
      ) : editing ? (
        <Editor current={q.data.current} onClose={() => setEditing(false)} />
      ) : q.data.current ? (
        <>
          <Shown n={q.data.current} />
          {q.data.earlier.length ? (
            <details className="print:hidden">
              <summary className="cursor-pointer text-sm text-muted hover:text-text">
                Earlier versions
              </summary>
              <div className="mt-3 flex flex-col gap-4">
                {q.data.earlier.map((n) => (
                  <Shown key={n.id} n={n} />
                ))}
              </div>
            </details>
          ) : null}
        </>
      ) : (
        <Card className="p-5 text-sm text-muted">
          No notice yet. The principal writes it, a lawyer checks it, and then parents see it in the
          parent app.
        </Card>
      )}
    </div>
  );
}

function Shown({ n }: { n: PrivacyNotice }) {
  return (
    <Card className="flex flex-col gap-4 p-5">
      <p className="text-xs text-muted">
        Version {n.version} · {formatIst(n.publishedAt)}
        {n.publishedByName ? ` · ${n.publishedByName}` : ''}
      </p>
      <p className="max-w-prose text-sm whitespace-pre-wrap">{n.body}</p>
      <ul className="flex flex-col gap-3">
        {n.purposes.map((p) => (
          <li
            key={p.key}
            className="rounded-[var(--radius-input)] border border-border p-3 text-sm"
          >
            <p className="font-medium">{p.title}</p>
            <p className="text-muted">{p.detail}</p>
            <p className="mt-2 hidden print:block">☐ Yes, I agree &nbsp;&nbsp; ☐ No</p>
          </li>
        ))}
      </ul>
      <div className="hidden gap-8 pt-8 text-sm print:flex">
        <span>Child’s name and class: ____________________</span>
        <span>Parent’s name and signature: ____________________</span>
        <span>Date: __________</span>
      </div>
    </Card>
  );
}

function Editor({ current, onClose }: { current: PrivacyNotice | null; onClose: () => void }) {
  const school = useBootstrap().data?.settings.school.name ?? 'The school';
  const publish = usePublishNotice();
  const [body, setBody] = useState(current?.body ?? starterBody(school));
  const [purposes, setPurposes] = useState<PrivacyPurpose[]>(
    () => current?.purposes ?? starterPurposes(),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (i: number, patch: Partial<PrivacyPurpose>) =>
    setPurposes((list) => list.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const r = PrivacyNoticeInputSchema.safeParse({ body, purposes });
        if (!r.success)
          return setErrors(
            Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])),
          );
        setErrors({});
        publish.mutate(r.data, {
          onSuccess: () => {
            toast.success('Notice published');
            onClose();
          },
        });
      }}
    >
      <p className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm">
        The starting text is only a guide, not legal advice. Have a lawyer check your wording before
        you publish. Every parent is then asked to answer again.
      </p>
      <Field label="Notice" error={errors.body}>
        {(p) => (
          <textarea
            {...p}
            rows={18}
            className={cn(inputClass, 'h-auto py-2')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        )}
      </Field>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">What you ask parents to agree to</h2>
        <p className="text-sm text-muted">
          Only extra uses that a parent can refuse. Parents answer each one separately.
        </p>
        {purposes.map((x, i) => (
          <Card key={x.key} className="flex flex-col gap-3 p-4">
            <Field label="Purpose" error={errors[`purposes.${i}.title`]}>
              {(p) => (
                <Input {...p} value={x.title} onChange={(e) => set(i, { title: e.target.value })} />
              )}
            </Field>
            <Field label="Explanation" error={errors[`purposes.${i}.detail`]}>
              {(p) => (
                <textarea
                  {...p}
                  rows={2}
                  className={cn(inputClass, 'h-auto py-2')}
                  value={x.detail}
                  onChange={(e) => set(i, { detail: e.target.value })}
                />
              )}
            </Field>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setPurposes((list) => list.filter((_, n) => n !== i))}
            >
              <Trash2 aria-hidden /> Remove
            </Button>
          </Card>
        ))}
        {errors.purposes ? (
          <p role="alert" className="text-sm text-danger">
            {errors.purposes}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={purposes.length >= 15}
          onClick={() =>
            setPurposes((list) => [...list, { key: crypto.randomUUID(), title: '', detail: '' }])
          }
        >
          <Plus aria-hidden /> Add a purpose
        </Button>
      </section>
      {publish.error ? (
        <p role="alert" className="text-sm text-danger">
          {publish.error.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={publish.isPending}>
          Publish to parents
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
