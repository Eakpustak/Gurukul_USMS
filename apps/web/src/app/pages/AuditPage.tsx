import { ScrollText } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AuditEntry } from '@usms/shared';
import {
  Avatar,
  Badge,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  type ColumnDef,
  Select,
} from '@usms/ui';
import { ApiError } from '../../lib/api';
import { describeAudit } from '../../lib/audit-text';
import { useBootstrap } from '../../lib/bootstrap';
import { formatIst, timeAgo } from '../../lib/format';
import { useAudit } from '../../lib/queries';

/** Not a record type: who opened health records and copies of a child's data. */
const OPENED = 'opened';
const ENTITIES = [
  { value: '', label: 'Everything' },
  { value: OPENED, label: 'Opened sensitive records' },
  { value: 'module', label: 'Modules' },
  { value: 'feature_flag', label: 'Feature flags' },
  { value: 'role', label: 'Roles' },
  { value: 'session', label: 'Sign-ins' },
  { value: 'user', label: 'Users' },
  { value: 'student', label: 'Students' },
  { value: 'staff', label: 'Staff' },
  { value: 'class', label: 'Classes' },
  { value: 'section', label: 'Sections' },
  { value: 'subject', label: 'Subjects' },
  { value: 'school_profile', label: 'School profile' },
  { value: 'academic_year', label: 'Academic years' },
];

function Json({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <p className="text-xs text-muted">{label}</p>
      <pre className="max-h-64 overflow-auto rounded-[var(--radius-input)] border border-border bg-bg p-3 font-mono text-xs leading-relaxed">
        {value == null ? '—' : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function AuditPage() {
  const { data: boot } = useBootstrap();
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const q = useAudit({
    entity: entity === OPENED ? '' : entity,
    action: action.trim(),
    opened: entity === OPENED,
  });
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);
  const moduleName = (k: string) => boot?.modules.find((m) => m.key === k)?.name ?? k;

  const columns = useMemo<ColumnDef<AuditEntry, unknown>[]>(
    () => [
      {
        header: 'When',
        cell: ({ row }) => (
          <time
            dateTime={row.original.at}
            title={formatIst(row.original.at)}
            className="whitespace-nowrap text-muted"
          >
            {timeAgo(row.original.at)}
          </time>
        ),
      },
      {
        header: 'Who',
        cell: ({ row }) => (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Avatar name={row.original.actorName ?? 'System'} className="size-6 text-[0.714rem]" />
            {row.original.actorName ?? 'System'}
          </span>
        ),
      },
      {
        header: 'What happened',
        cell: ({ row }) => (
          <span className="flex flex-col gap-0.5">
            <span>{describeAudit(row.original, moduleName)}</span>
            <span className="font-mono text-[0.786rem] text-muted">{row.original.action}</span>
          </span>
        ),
      },
      {
        header: 'Record',
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <Badge tone="outline">{row.original.entity}</Badge>
            {row.original.entityId ? (
              <span className="max-w-40 truncate font-mono text-xs text-muted">
                {row.original.entityId}
              </span>
            ) : null}
          </span>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boot],
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Audit log</h1>
          <p className="text-muted">
            Every change, who made it, and what it was before. Entries can't be edited or deleted.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            aria-label="Filter by record type"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
            className="h-10 rounded-[var(--radius-input)] border border-border bg-surface-3/60 px-3 text-sm"
          >
            {ENTITIES.map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </Select>
          <Input
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Action starts with…"
            aria-label="Filter by action"
            className="sm:w-56"
          />
        </div>
      </header>

      <DataTable
        caption="Audit log entries, newest first"
        columns={columns}
        data={rows}
        loading={q.isLoading}
        getRowId={(r) => r.id}
        expandedId={expanded}
        onRowClick={(r) => setExpanded((cur) => (cur === r.id ? null : r.id))}
        renderExpanded={(row) => (
          <div className="flex flex-col gap-3">
            {row.original.before == null && row.original.after == null ? (
              <p className="text-sm text-muted">
                This action doesn't change any fields, so there's no before and after.
              </p>
            ) : (
              <div className="flex flex-col gap-3 md:flex-row">
                <Json label="Before" value={row.original.before} />
                <Json label="After" value={row.original.after} />
              </div>
            )}
            <p className="text-xs text-muted">
              {formatIst(row.original.at)} IST
              {row.original.requestId ? (
                <>
                  {' '}
                  · request <span className="font-mono">{row.original.requestId}</span>
                </>
              ) : null}
            </p>
          </div>
        )}
        error={
          q.error ? (
            <ErrorState
              detail={q.error.message}
              requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
              onRetry={() => void q.refetch()}
            />
          ) : undefined
        }
        empty={
          <EmptyState
            icon={<ScrollText />}
            title={entity || action ? 'No entries match these filters' : 'Nothing recorded yet'}
          >
            {entity || action ? 'Try clearing a filter.' : 'Changes anyone makes will appear here.'}
          </EmptyState>
        }
        footer={
          q.hasNextPage ? (
            <Button
              variant="ghost"
              size="sm"
              loading={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              Load older entries
            </Button>
          ) : rows.length ? (
            <p className="text-xs text-muted">That's everything.</p>
          ) : undefined
        }
      />
    </div>
  );
}
