import { ATTENDANCE_PERMISSIONS as P, type Scope } from '@usms/shared';
import type { PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';

export type AllowedSections = 'all' | Set<string>;

/** Taking attendance, or asking to correct it, is the class teacher's (attendance.md §3). */
const CLASS_TEACHER_ONLY: string[] = [P.mark, P.correctionRequest];

/** Sections of `yearId` the caller may use with `permission`: all, a list, or none. */
export async function allowedSections(
  ctx: PlatformContext,
  who: Principal,
  permission: string,
  yearId: string,
): Promise<AllowedSections> {
  const scope: Scope | null = scopeFor(who, permission);
  if (scope === 'all') return 'all';
  if (scope === 'own-class' && CLASS_TEACHER_ONLY.includes(permission))
    return new Set(await ctx.scopes.classSections(who.userId, yearId));
  if (scope === 'own-class') return new Set(await ctx.scopes.ownSections(who.userId, yearId));
  return new Set();
}

export const allows = (a: AllowedSections, sectionId: string) => a === 'all' || a.has(sectionId);
