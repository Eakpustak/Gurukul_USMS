import type { Scope } from '@usms/shared';
import type { Principal } from '../context.js';

/** Which sections a user teaches in a year. Supplied by the staff module; none → no sections. */
export type OwnSectionsProvider = (userId: string, academicYearId: string) => Promise<string[]>;

/**
 * Row-level scope helpers (RBAC.md §1 "own-class"). Modules that know *who teaches where*
 * provide; modules that hold class data (students, attendance, marks) ask. This keeps
 * students independent of staff: if nobody provides, "own class" simply means nothing.
 */
export class Scopes {
  private ownSectionsProvider: OwnSectionsProvider | null = null;

  provideOwnSections(fn: OwnSectionsProvider) {
    this.ownSectionsProvider = fn;
  }

  async ownSections(userId: string, academicYearId: string): Promise<string[]> {
    return this.ownSectionsProvider ? this.ownSectionsProvider(userId, academicYearId) : [];
  }
}

/** The principal's scope for a permission, or null if they don't have it. */
export const scopeFor = (p: Principal | undefined, permission: string): Scope | null =>
  p?.permissions.get(permission) ?? null;
