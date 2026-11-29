import type { Scope } from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';

export type AllowedSections = 'all' | Set<string>;

/** Sections of `yearId` the caller may use with `permission`: all, a list, or none. */
export async function allowedSections(
  ctx: PlatformContext,
  who: Principal,
  permission: string,
  yearId: string,
): Promise<AllowedSections> {
  const scope: Scope | null = scopeFor(who, permission);
  if (scope === 'all') return 'all';
  if (scope === 'own-class') return new Set(await ctx.scopes.ownSections(who.userId, yearId));
  return new Set();
}

export const allows = (a: AllowedSections, sectionId: string) => a === 'all' || a.has(sectionId);
