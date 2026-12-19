import { needsTwoStep, todayIst } from '@usms/shared';
import type { AuditInput, AuditRequestMeta, Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';
import { notify } from '../../core-notifications/index.js';
import { auditRepo, isSensitiveView } from '../repo/audit.repo.js';

/** Openings of sensitive records by one person in a day before the school is told. */
export const SENSITIVE_VIEWS_PER_DAY = 50;
const WATCHERS = ['super_admin', 'principal'];

interface Alert {
  type: string;
  title: string;
  body: string;
  /** Only these people, instead of the Super Admin and Principal. */
  userIds?: string[];
  dedupeKey?: string;
}

const rolesIn = (v: unknown): string[] => {
  const roles = (v as { roles?: unknown } | null | undefined)?.roles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : [];
};
const userIn = (v: unknown): string | null => {
  const id = (v as { userId?: unknown } | null | undefined)?.userId;
  return typeof id === 'string' ? id : null;
};

/**
 * Unusual activity the Super Admin and Principal hear about (decided 2026-12-19, SECURITY.md):
 * a locked staff login, one person opening many sensitive records, and changes to who can do what.
 * A sign-in from a new browser is told only to the person themself.
 * Runs inside the audited change, so an alert exists only if the change does.
 */
export async function raiseAlerts(tx: Tx, meta: AuditRequestMeta, input: AuditInput) {
  if (!tenant.schoolId()) return;
  const alert = await alertFor(tx, meta, input);
  if (!alert) return;
  if (alert.userIds) await notify(tx, { ...alert, userIds: alert.userIds });
  else
    await notify(tx, {
      ...alert,
      userIds: await auditRepo.activeUsersWithRoles(tx, WATCHERS),
      link: '/audit',
    });
}

async function alertFor(
  tx: Tx,
  meta: AuditRequestMeta,
  { action, entityId, before, after }: AuditInput,
): Promise<Alert | null> {
  const nameOf = async (id: string | null | undefined, otherwise: string) =>
    (id ? await auditRepo.userName(tx, id) : null) ?? otherwise;
  const by = () =>
    meta.actorRole === 'platform'
      ? Promise.resolve('EakPustak')
      : nameOf(meta.actorId, 'the system');

  if (action === 'auth.new-device' && entityId) {
    const when = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date());
    const device = (after as { device?: string } | undefined)?.device ?? 'An unknown device';
    return {
      type: 'security.sign-in.new-device',
      title: 'New sign-in to your account',
      body: `${device}, ${when}. If this wasn’t you, change your password and tell the school office.`,
      userIds: [entityId],
    };
  }

  if (action === 'auth.locked') {
    if (!(after as { staff?: boolean } | undefined)?.staff) return null;
    return {
      type: 'security.sign-in.locked',
      title: `Sign-in locked for ${await nameOf(entityId, 'a staff member')}`,
      body: 'Too many wrong passwords or codes. The login opens again in 15 minutes. If it wasn’t them, reset their password.',
      dedupeKey: `security.locked:${entityId}:${todayIst()}`,
    };
  }

  if (isSensitiveView(action) && meta.actorId) {
    const since = new Date(`${todayIst()}T00:00:00+05:30`);
    const opened = await auditRepo.sensitiveViewsSince(tx, meta.actorId, since);
    if (opened < SENSITIVE_VIEWS_PER_DAY) return null;
    return {
      type: 'security.sensitive-views',
      title: `${await by()} opened many sensitive records today`,
      body: `${SENSITIVE_VIEWS_PER_DAY} or more health records, data copies or salary files. Check the audit log if you don’t expect this.`,
      dedupeKey: `security.views:${meta.actorId}:${todayIst()}`,
    };
  }

  if (action === 'staff.access.grant' || action === 'staff.access.roles') {
    const had = rolesIn(before);
    const gained = rolesIn(after).filter((r) => !had.includes(r) && needsTwoStep([r]));
    if (!gained.length) return null;
    const labels = await auditRepo.roleNames(tx, gained);
    return {
      type: 'security.role.granted',
      title: `${await nameOf(userIn(after), 'A staff member')} is now ${labels.join(', ')}`,
      body: `Given by ${await by()}. If you don’t expect this, change it on their staff profile.`,
    };
  }

  if (action === 'rbac.role.permissions.update') {
    const [label] = entityId ? await auditRepo.roleNamesById(tx, entityId) : [];
    return {
      type: 'security.role.changed',
      title: `What ${label ?? 'a role'} can do was changed`,
      body: `Changed by ${await by()}. The audit log shows the permissions before and after.`,
    };
  }

  const ownerReset =
    action === 'school.owner.reset' && (after as { twoStep?: string } | undefined)?.twoStep;
  if (action === 'staff.access.two-step-reset' || ownerReset) {
    const who = ownerReset ? entityId : userIn(after);
    return {
      type: 'security.two-step.reset',
      title: `Two-step sign-in was reset for ${await nameOf(who, 'a staff member')}`,
      body: `Reset by ${await by()}. They set it up again at their next sign-in.`,
    };
  }
  return null;
}
