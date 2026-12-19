import type { PersonalDataSection } from '@usms/shared';
import type { Tx } from './context.js';
import type { Db } from './db/index.js';

/**
 * What each module holds about a child (docs/modules/privacy.md). A module registers itself in its
 * routes, like search providers, so it alone reads and erases its own tables. Switched-off modules
 * count too: their data is still there.
 */
export interface PersonalDataSource {
  moduleKey: string;
  /** Lower first. */
  order: number;
  /** For the copy given to a parent: plain words, no ids. Empty tables are left out. */
  copy: (db: Db, studentId: string) => Promise<PersonalDataSection[]>;
  /**
   * Erases what the school decided goes when a child's data is erased. Returns how many entries of
   * each kind went, and the stored files to remove once the transaction has committed.
   */
  erase?: (
    tx: Tx,
    studentId: string,
    at: Date,
  ) => Promise<{ counts: Record<string, number>; fileIds?: string[] }>;
}

export class PersonalData {
  private sources = new Map<string, PersonalDataSource>();
  register(source: PersonalDataSource) {
    this.sources.set(source.moduleKey, source);
  }
  all() {
    return [...this.sources.values()].sort((a, b) => a.order - b.order);
  }
}
