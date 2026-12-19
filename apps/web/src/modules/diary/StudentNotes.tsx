import { Send, Trash2, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { DiaryOptions } from '@usms/shared';
import { cn, Button, Card, ErrorState, Field, Input, Skeleton, inputClass, toast } from '@usms/ui';
import { useDiaryNotes, useNoteAction } from './api';

/** Notes about chosen students (issue #41): each child's parents see only their own, at once. */
export function StudentNotes({
  section,
  date,
  canWrite,
}: {
  section: DiaryOptions['sections'][number];
  date: string;
  canWrite: boolean;
}) {
  const q = useDiaryNotes(section.id, date);
  const act = useNoteAction(section.id, date);
  const subjects = section.subjects.filter((s) => s.canWrite);
  const [chosen, setChosen] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [subjectId, setSubjectId] = useState(
    section.canWriteGeneral ? '' : (subjects[0]?.id ?? ''),
  );
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (q.isPending) return <Skeleton className="h-40" aria-busy />;
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;

  const needle = find.trim().toLowerCase();
  const shown = q.data.students.filter(
    (s) => !needle || s.name.toLowerCase().includes(needle) || String(s.rollNo) === needle,
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!chosen.length) return setError('Choose at least one student.');
    if (text.trim().length < 2) return setError('Write the note.');
    setError(null);
    act.mutate(
      {
        send: {
          sectionId: section.id,
          date,
          studentIds: chosen,
          subjectId: subjectId || null,
          text,
        },
      },
      {
        onSuccess: () => {
          toast.success(
            chosen.length === 1 ? 'Note sent' : `Note sent about ${chosen.length} students`,
            { description: 'Only their own parents see it.' },
          );
          setChosen([]);
          setText('');
          setFind('');
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <UserRound className="size-4 text-muted" aria-hidden /> Notes to chosen students
        </h2>
        <p className="text-sm text-muted">
          Sent at once to each student’s own parents. It isn’t on the class page.
        </p>
      </div>
      {q.data.data.length ? (
        <ul className="flex flex-col divide-y divide-border text-sm">
          {q.data.data.map((n) => (
            <li key={n.id} className="flex items-start gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{n.studentName}</span>
                {n.subjectName ? <span className="text-muted"> · {n.subjectName}</span> : null}
                <span className="block whitespace-pre-line">{n.text}</span>
              </span>
              {n.canRemove ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Take back the note about ${n.studentName}`}
                  onClick={() =>
                    act.mutate(
                      { remove: n.id },
                      {
                        onSuccess: () => toast.success('Note taken back'),
                        onError: (e) =>
                          toast.error('Couldn’t take it back', { description: e.message }),
                      },
                    )
                  }
                >
                  <Trash2 />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canWrite && q.data.students.length ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm">
              Students{chosen.length ? ` · ${chosen.length} chosen` : ''}
            </legend>
            <Input
              aria-label="Find a student"
              placeholder="Find by name or roll no."
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            <div className="max-h-44 overflow-y-auto rounded-[var(--radius-input)] border border-border p-1">
              {shown.map((s) => (
                <label
                  key={s.id}
                  className="flex min-h-9 cursor-pointer items-center gap-2 rounded-[6px] px-2 text-sm hover:bg-surface-2"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--brand)]"
                    checked={chosen.includes(s.id)}
                    onChange={(e) =>
                      setChosen((c) =>
                        e.target.checked ? [...c, s.id] : c.filter((id) => id !== s.id),
                      )
                    }
                  />
                  <span className="w-6 text-right tabular-nums text-muted">{s.rollNo ?? ''}</span>
                  {s.name}
                </label>
              ))}
              {shown.length ? null : (
                <p className="px-2 py-1.5 text-sm text-muted">No student matches.</p>
              )}
            </div>
          </fieldset>
          {subjects.length ? (
            <Field label="Subject" hint={section.canWriteGeneral ? 'Optional' : undefined}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  {section.canWriteGeneral ? <option value="">No subject</option> : null}
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          <Field label="Note">
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={1000}
                className={cn(inputClass, 'h-auto py-2')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" loading={act.isPending} className="self-end">
            <Send /> Send note
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
