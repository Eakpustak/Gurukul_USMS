import { useNavigate, useSearch } from '@tanstack/react-router';
import { Inbox, LibraryBig, NotebookPen, Paperclip, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { Homework } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
  inputClass,
  cn,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useHomeworkOptions, useSectionHomework } from '../api';
import { dueLabel } from '../dates';
import { HandInsDialog } from '../HandInsDialog';
import { HomeworkEditor } from '../HomeworkEditor';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/homework';

export default function HomeworkPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { section?: string };
  const opts = useHomeworkOptions();
  const sections = opts.data?.sections ?? [];
  const section = sections.find((s) => s.id === search.section) ?? sections[0];
  const list = useSectionHomework(section?.id);
  const [editing, setEditing] = useState<{ homework: Homework | null } | null>(null);
  const [handIns, setHandIns] = useState<Homework | null>(null);

  const today = opts.data?.today ?? '';
  const canSet = section?.subjects.some((s) => s.canSet) ?? false;
  const rows = list.data?.data ?? [];
  const upcoming = rows.filter((h) => h.dueOn >= today).reverse();
  const past = rows.filter((h) => h.dueOn < today);

  if (opts.isError) {
    return (
      <ErrorState
        detail={opts.error.message}
        requestId={opts.error instanceof ApiError ? opts.error.requestId : undefined}
        onRetry={() => void opts.refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Homework</h1>
          <p className="text-sm text-muted">
            Set homework for a section. Its parents are told in the app.
          </p>
        </div>
        {canSet ? (
          <Button variant="primary" onClick={() => setEditing({ homework: null })}>
            <Plus /> Set homework
          </Button>
        ) : null}
      </header>

      {opts.isPending ? (
        <Skeleton className="h-10 w-56" aria-busy />
      ) : sections.length ? (
        <div className="max-w-56">
          <Field label="Section">
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={section?.id ?? ''}
                onChange={(e) =>
                  void navigate({
                    to: PAGE,
                    search: { section: e.target.value } as never,
                    replace: true,
                  })
                }
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      ) : (
        <EmptyState icon={<NotebookPen />} title="No sections yet">
          You see the sections you teach a subject in or are class teacher of. Ask the office to
          assign them in Staff.
        </EmptyState>
      )}

      {!section ? null : list.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState
          detail={list.error.message}
          requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
          onRetry={() => void list.refetch()}
        />
      ) : !rows.length ? (
        <EmptyState icon={<NotebookPen />} title={`No homework for ${section.label}`}>
          {canSet ? 'Set the first one; parents see it straight away.' : 'Check back later.'}
        </EmptyState>
      ) : (
        <>
          <Group
            title="Due"
            empty="Nothing due today or later."
            rows={upcoming}
            today={today}
            onEdit={(h) => setEditing({ homework: h })}
            onHandIns={setHandIns}
          />
          {past.length ? (
            <Group
              title="Earlier"
              rows={past}
              today={today}
              onEdit={(h) => setEditing({ homework: h })}
              onHandIns={setHandIns}
            />
          ) : null}
        </>
      )}

      {section ? (
        <HomeworkEditor
          open={!!editing}
          homework={
            editing?.homework
              ? (rows.find((r) => r.id === editing.homework!.id) ?? editing.homework)
              : null
          }
          section={section}
          today={today}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <HandInsDialog homework={handIns} onClose={() => setHandIns(null)} />
    </div>
  );
}

function Group({
  title,
  empty,
  rows,
  today,
  onEdit,
  onHandIns,
}: {
  title: string;
  empty?: string;
  rows: Homework[];
  today: string;
  onEdit: (h: Homework) => void;
  onHandIns: (h: Homework) => void;
}) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="text-sm font-medium text-muted">{title}</h2>
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          {rows.map((h) => (
            <li key={h.id}>
              <Card className="flex items-start gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{h.title}</span>
                    <Badge tone="outline">{h.subjectName}</Badge>
                    {h.closedAt ? <Badge tone="neutral">Closed</Badge> : null}
                    {h.files.length ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted">
                        <Paperclip className="size-3" aria-hidden /> {h.files.length}
                      </span>
                    ) : null}
                    {h.resources.length ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted">
                        <LibraryBig className="size-3" aria-hidden />
                        <span className="sr-only">Library items:</span> {h.resources.length}
                      </span>
                    ) : null}
                  </div>
                  {h.details ? (
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted">
                      {h.details}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      'text-sm',
                      h.dueOn === today ? 'font-medium text-warning' : 'text-muted',
                    )}
                  >
                    {h.dueOn < today ? 'Was due ' : 'Due '}
                    {dueLabel(h.dueOn, today).replace(/^(Today|Tomorrow)$/, (m) => m.toLowerCase())}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => onHandIns(h)}>
                    <Inbox /> {h.handIns}
                    <span className="sr-only"> handed in, see hand-ins</span>
                  </Button>
                  {h.canManage ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Change ${h.title}`}
                      onClick={() => onEdit(h)}
                    >
                      <Pencil />
                    </Button>
                  ) : null}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
