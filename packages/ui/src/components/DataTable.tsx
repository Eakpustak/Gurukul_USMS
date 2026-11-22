import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
} from '@tanstack/react-table';
import { Fragment, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { Skeleton } from './Skeleton.js';

export type { ColumnDef };

interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  loading?: boolean;
  /** Rendered instead of rows when data is empty and not loading. */
  empty?: ReactNode;
  error?: ReactNode;
  getRowId?: (row: T) => string;
  /** Optional expanded content under a row. */
  renderExpanded?: (row: Row<T>) => ReactNode;
  expandedId?: string | null;
  onRowClick?: (row: T) => void;
  footer?: ReactNode;
  caption: string;
  className?: string;
}

/**
 * The one table abstraction (ARCHITECTURE §6). Server-driven: callers own paging/filters.
 * Sticky header, dense rows, keyboard-activatable rows, skeleton loading.
 */
export function DataTable<T>({
  columns,
  data,
  loading,
  empty,
  error,
  getRowId,
  renderExpanded,
  expandedId,
  onRowClick,
  footer,
  caption,
  className,
}: DataTableProps<T>) {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: getRowId ? (r) => getRowId(r) : undefined,
  });
  const colCount = table.getAllLeafColumns().length;

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-1',
        className,
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-surface-1/95 backdrop-blur">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-border">
                {hg.headers.map((h) => (
                  <th
                    key={h.id}
                    scope="col"
                    className="h-10 whitespace-nowrap px-4 text-xs font-medium text-muted"
                  >
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-b border-border/60 last:border-0">
                  {Array.from({ length: colCount }, (_, j) => (
                    <td key={j} className="h-12 px-4">
                      <Skeleton className={cn('h-3.5', j === 0 ? 'w-24' : 'w-full max-w-40')} />
                    </td>
                  ))}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={colCount}>{error}</td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={colCount}>{empty}</td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => {
                const open = expandedId != null && row.id === expandedId;
                return (
                  <Fragment key={row.id}>
                    <tr
                      className={cn(
                        'border-b border-border/60 transition-colors last:border-0',
                        onRowClick &&
                          'cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2',
                        open && 'bg-surface-2',
                      )}
                      onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                      onKeyDown={
                        onRowClick
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onRowClick(row.original);
                              }
                            }
                          : undefined
                      }
                      tabIndex={onRowClick ? 0 : undefined}
                      aria-expanded={renderExpanded ? open : undefined}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="h-12 px-4 align-middle">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                    {open && renderExpanded ? (
                      <tr className="border-b border-border/60 bg-surface-2/60">
                        <td colSpan={colCount} className="px-4 py-4">
                          {renderExpanded(row)}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {footer ? <div className="border-t border-border px-4 py-3">{footer}</div> : null}
    </div>
  );
}
