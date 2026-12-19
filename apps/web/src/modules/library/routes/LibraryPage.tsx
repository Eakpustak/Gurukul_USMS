import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  Download,
  ExternalLink,
  FileText,
  ImageIcon,
  LibraryBig,
  Link2,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import {
  LIBRARY_CATEGORIES,
  LIBRARY_CATEGORY_LABEL,
  LIBRARY_STATUSES,
  type LibraryCategory,
  type LibraryResource,
  type LibraryStatus,
} from '@usms/shared';
import {
  cn,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  inputClass,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatSize } from '../../../lib/files';
import { formatDate } from '../../../lib/format';
import { useCan } from '../../../lib/bootstrap';
import { LIBRARY_PERMISSIONS } from '@usms/shared';
import { useLibrary, useLibraryOptions, type LibraryFilters } from '../api';
import { ResourceDialog } from '../ResourceDialog';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/library';
const STATUS_LABEL: Record<LibraryStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
};

export default function LibraryPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as LibraryFilters;
  const filters: LibraryFilters = {
    ...(search.classId ? { classId: search.classId } : {}),
    ...(search.subjectId ? { subjectId: search.subjectId } : {}),
    ...(search.category && LIBRARY_CATEGORIES.includes(search.category)
      ? { category: search.category }
      : {}),
    ...(search.status && LIBRARY_STATUSES.includes(search.status) ? { status: search.status } : {}),
    ...(search.q ? { q: search.q } : {}),
  };
  const opts = useLibraryOptions();
  const list = useLibrary(filters);
  const canAdd = useCan(LIBRARY_PERMISSIONS.manage);
  const [editing, setEditing] = useState<{ resource: LibraryResource | null } | null>(null);
  const [q, setQ] = useState(filters.q ?? '');

  const go = (patch: Partial<LibraryFilters>) =>
    void navigate({
      to: PAGE,
      search: Object.fromEntries(
        Object.entries({ ...filters, ...patch }).filter(([, v]) => v),
      ) as never,
      replace: true,
    });
  const subjects = [
    ...new Map(
      (opts.data?.classes ?? []).flatMap((c) => c.subjects.map((s) => [s.id, s.name] as const)),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = list.data?.data ?? [];

  if (opts.isError)
    return (
      <ErrorState
        detail={opts.error.message}
        requestId={opts.error instanceof ApiError ? opts.error.requestId : undefined}
        onRetry={() => void opts.refetch()}
      />
    );

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Study material</h1>
          <p className="text-sm text-muted">
            Notes, worksheets, question papers and links. Parents see what’s published for their
            child’s class.
          </p>
        </div>
        {canAdd && opts.data ? (
          <Button variant="primary" size="sm" onClick={() => setEditing({ resource: null })}>
            <Plus /> Add material
          </Button>
        ) : null}
      </header>

      <div className="flex flex-wrap items-end gap-2">
        <form
          className="relative min-w-48 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: q.trim() || undefined });
          }}
        >
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <Input
            aria-label="Search study material"
            placeholder="Search titles and descriptions"
            className="h-8 pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => go({ q: q.trim() || undefined })}
          />
        </form>
        <select
          aria-label="Class"
          className={cn(inputClass, 'h-8 w-auto py-0 text-sm')}
          value={filters.classId ?? ''}
          onChange={(e) => go({ classId: e.target.value || undefined })}
        >
          <option value="">All classes</option>
          {opts.data?.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Subject"
          className={cn(inputClass, 'h-8 w-auto py-0 text-sm')}
          value={filters.subjectId ?? ''}
          onChange={(e) => go({ subjectId: e.target.value || undefined })}
        >
          <option value="">All subjects</option>
          {subjects.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Kind"
          className={cn(inputClass, 'h-8 w-auto py-0 text-sm')}
          value={filters.category ?? ''}
          onChange={(e) => go({ category: (e.target.value || undefined) as LibraryCategory })}
        >
          <option value="">All kinds</option>
          {LIBRARY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {LIBRARY_CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        {canAdd ? (
          <select
            aria-label="Status"
            className={cn(inputClass, 'h-8 w-auto py-0 text-sm')}
            value={filters.status ?? ''}
            onChange={(e) => go({ status: (e.target.value || undefined) as LibraryStatus })}
          >
            <option value="">Any status</option>
            {LIBRARY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {list.isPending || opts.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-[10px]" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState
          detail={list.error.message}
          requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
          onRetry={() => void list.refetch()}
        />
      ) : !rows.length ? (
        <EmptyState
          icon={<LibraryBig />}
          title={Object.keys(filters).length ? 'Nothing matches' : 'No study material yet'}
        >
          {Object.keys(filters).length
            ? 'Try another class, subject or search.'
            : canAdd
              ? 'Add notes, worksheets, question papers or links for your classes.'
              : 'Check back later.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id}>
              <ResourceRow r={r} onEdit={() => setEditing({ resource: r })} />
            </li>
          ))}
        </ul>
      )}

      {opts.data ? (
        <ResourceDialog
          open={!!editing}
          resource={
            editing?.resource
              ? (rows.find((r) => r.id === editing.resource!.id) ?? editing.resource)
              : null
          }
          options={opts.data}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

export function ResourceIcon({ r }: { r: LibraryResource }) {
  const Icon =
    r.kind === 'link' ? Link2 : r.file?.mime === 'application/pdf' ? FileText : ImageIcon;
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
      <Icon className="size-4" aria-hidden />
    </span>
  );
}

function ResourceRow({ r, onEdit }: { r: LibraryResource; onEdit: () => void }) {
  const open = r.kind === 'link' ? r.url! : r.file!.viewUrl;
  return (
    <Card className="flex items-start gap-3 px-4 py-3">
      <ResourceIcon r={r} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={open}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium hover:underline"
          >
            {r.title}
          </a>
          {r.status !== 'published' ? (
            <Badge tone={r.status === 'draft' ? 'outline' : 'neutral'}>
              {STATUS_LABEL[r.status]}
            </Badge>
          ) : null}
          {r.viewOnly ? <Badge tone="outline">View only</Badge> : null}
        </div>
        <p className="mt-0.5 text-xs text-muted">
          {[
            LIBRARY_CATEGORY_LABEL[r.category],
            r.subjectName,
            r.schoolWide ? 'Whole school' : r.targets.map((t) => t.label).join(', '),
            r.file ? formatSize(r.file.size) : null,
            r.publishedAt ? `Published ${formatDate(r.publishedAt.slice(0, 10))}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {r.description ? (
          <p className="mt-1 line-clamp-2 text-sm text-muted">{r.description}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {r.kind === 'link' ? (
          <Button asChild variant="ghost" size="icon-sm" aria-label={`Open ${r.title}`}>
            <a href={r.url!} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
            </a>
          </Button>
        ) : r.file?.downloadUrl ? (
          <Button asChild variant="ghost" size="icon-sm" aria-label={`Download ${r.title}`}>
            <a href={r.file.downloadUrl}>
              <Download />
            </a>
          </Button>
        ) : null}
        {r.canManage ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Change ${r.title}`} onClick={onEdit}>
            <Pencil />
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
