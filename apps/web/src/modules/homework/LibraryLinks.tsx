import { t } from '../../lib/i18n';
import { Download, FileText, ImageIcon, LibraryBig, Link2, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  HOMEWORK_MAX_RESOURCES,
  LIBRARY_CATEGORY_LABEL,
  type Homework,
  type HomeworkResource,
} from '@usms/shared';
import { Badge, Button, Skeleton, inputClass } from '@usms/ui';
import { useModuleEnabled } from '../../lib/bootstrap';
import { useLinkableResources, useResourceLink } from './api';

const iconOf = (r: Pick<HomeworkResource, 'kind' | 'mime'>) =>
  r.kind === 'link' ? Link2 : r.mime === 'application/pdf' ? FileText : ImageIcon;

/**
 * Linked library material (homework.md §13 (15)–(19)), for parents and staff. Parents get no
 * download link for view-only material; staff see material archived since as unavailable.
 */
export function ResourceList({
  resources,
  onRemove,
}: {
  resources: HomeworkResource[];
  onRemove?: (id: string) => void;
}) {
  if (!resources.length) return null;
  return (
    <ul
      aria-label={t('Study material')}
      className="flex flex-col divide-y divide-border rounded-[10px] border border-border"
    >
      {resources.map((r) => {
        const Icon = iconOf(r);
        const open = r.kind === 'link' ? r.url : r.viewUrl;
        return (
          <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <Icon className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1">
              {open && r.available ? (
                <a
                  href={open}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate hover:underline"
                >
                  {r.title}
                </a>
              ) : (
                <span className="block truncate text-muted">{r.title}</span>
              )}
              <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                {t(LIBRARY_CATEGORY_LABEL[r.category])}
                {!r.available ? <Badge tone="warning">Archived in the library</Badge> : null}
              </span>
            </span>
            {r.downloadUrl && r.available ? (
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={t('Download {name}', { name: r.title })}
              >
                <a href={r.downloadUrl}>
                  <Download />
                </a>
              </Button>
            ) : null}
            {onRemove ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Unlink ${r.title}`}
                onClick={() => onRemove(r.id)}
              >
                <X />
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** In the editor of an existing homework: link and unlink library material (Library module on). */
export function LibraryLinks({ homework }: { homework: Homework }) {
  const enabled = useModuleEnabled('library');
  const link = useResourceLink(homework.id);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!enabled && !homework.resources.length) return null;
  const full = homework.resources.length >= HOMEWORK_MAX_RESOURCES;

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-2 text-sm font-medium">
        <LibraryBig className="size-4 text-muted" aria-hidden /> From the library
      </span>
      {homework.resources.length ? (
        <ResourceList
          resources={homework.resources}
          onRemove={(resourceId) =>
            link.mutate(
              { kind: 'unlink', resourceId },
              { onError: (e) => setError(e.message), onSuccess: () => setError(null) },
            )
          }
        />
      ) : (
        <p className="text-xs text-muted">
          Notes, worksheets or a video already in the library. Parents can open them here.
        </p>
      )}
      {enabled && picking && !full ? (
        <Picker
          homework={homework}
          busy={link.isPending}
          onPick={(resourceId) =>
            link.mutate(
              { kind: 'link', resourceId },
              {
                onError: (e) => setError(e.message),
                onSuccess: () => setError(null),
              },
            )
          }
          onClose={() => setPicking(false)}
        />
      ) : enabled && !full ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => setPicking(true)}
        >
          <Plus /> Link from the library
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Picker({
  homework,
  busy,
  onPick,
  onClose,
}: {
  homework: Homework;
  busy: boolean;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [allSubjects, setAllSubjects] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const list = useLinkableResources({
    subjectId: allSubjects ? undefined : homework.subjectId,
    q: q || undefined,
  });
  const linked = new Set(homework.resources.map((r) => r.id));
  const found = list.data?.data ?? [];
  const items = found.filter((r) => !linked.has(r.id)).slice(0, 8);
  const where = allSubjects ? '' : ` for ${homework.subjectName}`;
  const hint = allSubjects ? '' : ' Tick the box above to see other subjects.';
  const empty = found.length
    ? q
      ? 'Everything that matches is already linked.'
      : `Everything published${where} is already linked.${hint}`
    : q
      ? 'Nothing published matches.'
      : allSubjects
        ? 'Nothing is published in the library yet.'
        : `Nothing published${where} yet.${hint}`;

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
      <div className="flex items-center gap-2">
        <input
          type="search"
          className={inputClass}
          placeholder="Search published material"
          aria-label="Search the library"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={allSubjects}
          onChange={(e) => setAllSubjects(e.target.checked)}
        />
        Show every subject, not only {homework.subjectName}
      </label>
      {list.isError ? (
        <p role="alert" className="text-sm text-danger">
          {list.error.message}
        </p>
      ) : !list.data ? (
        <Skeleton className="h-16" aria-busy />
      ) : items.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((r) => {
            const Icon =
              r.kind === 'link' ? Link2 : r.file?.mime === 'application/pdf' ? FileText : ImageIcon;
            return (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{r.title}</span>
                  <span className="text-xs text-muted">
                    {[
                      LIBRARY_CATEGORY_LABEL[r.category],
                      r.subjectName,
                      r.schoolWide ? 'Whole school' : r.targets.map((t) => t.label).join(', '),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onPick(r.id)}
                  aria-label={`Link ${r.title}`}
                >
                  Link
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </div>
  );
}
