import type { ImportEntity, ImportRowOutcome, TemplateColumn } from '@usms/shared';
import type { AuditRequestMeta } from './context.js';

export type RawRow = Record<string, string | undefined>;
export type StoredRows = Array<{ row: number; raw: RawRow }>;

/**
 * What a module provides so `data-tools` can import its records without depending on it.
 * Row rules (validation, duplicates) stay in the owning module.
 */
export interface ImportHandler {
  entity: ImportEntity;
  /** Owning module: imports are refused while it is switched off. */
  moduleKey: string;
  /** Permission (besides data-tools' own) needed to import this entity. */
  permission: string;
  templateVersion: string;
  columns: readonly TemplateColumn[];
  /** Extra sections for the Excel template's "Read me" sheet (e.g. this year's classes). */
  readMe?: () => Promise<Array<{ heading: string; rows: string[][] }>>;
  /** Dry run: writes nothing. */
  plan: (
    rows: StoredRows,
    onDuplicate: 'skip' | 'reject',
  ) => Promise<{ outcomes: ImportRowOutcome[] }>;
  /** Re-validates, then writes valid rows in one transaction. */
  commit: (
    rows: StoredRows,
    onDuplicate: 'skip' | 'reject',
    meta: AuditRequestMeta,
    ref: { jobId: string; fileSha256: string; templateVersion: string },
  ) => Promise<{ created: number; skipped: number; outcomes: ImportRowOutcome[] }>;
}

export class Imports {
  private handlers = new Map<ImportEntity, ImportHandler>();
  provide(h: ImportHandler) {
    this.handlers.set(h.entity, h);
  }
  get(entity: ImportEntity) {
    return this.handlers.get(entity) ?? null;
  }
}
