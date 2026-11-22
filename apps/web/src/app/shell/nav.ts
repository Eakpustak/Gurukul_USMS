import { CORE_PERMISSIONS, type Bootstrap } from '@usms/shared';
import type { ClientModule, ClientNavItem } from '../module-kit';
import { hasPermission } from '../../lib/bootstrap';

export interface NavEntry extends ClientNavItem {
  moduleKey?: string;
  shortcut?: string;
}

export const CORE_NAV: NavEntry[] = [
  { label: 'Dashboard', icon: 'layout-dashboard', to: '/', shortcut: 'g d' },
  {
    label: 'Calendar',
    icon: 'calendar-days',
    to: '/calendar',
    permission: CORE_PERMISSIONS.calendarRead,
    shortcut: 'g c',
  },
];

export const ADMIN_NAV: NavEntry[] = [
  {
    label: 'Modules',
    icon: 'blocks',
    to: '/modules',
    permission: CORE_PERMISSIONS.moduleRead,
    shortcut: 'g m',
  },
  {
    label: 'Roles',
    icon: 'shield-check',
    to: '/roles',
    permission: CORE_PERMISSIONS.roleRead,
    shortcut: 'g r',
  },
  {
    label: 'Audit log',
    icon: 'scroll-text',
    to: '/audit',
    permission: CORE_PERMISSIONS.auditRead,
    shortcut: 'g a',
  },
  {
    label: 'Settings',
    icon: 'settings',
    to: '/settings',
    permission: CORE_PERMISSIONS.profileRead,
    shortcut: 'g s',
  },
];

const allowed = (b: Bootstrap | undefined) => (item: { permission?: string }) =>
  !item.permission || hasPermission(b?.permissions, item.permission);

/** Nav items of enabled client modules the user may see. Pure → unit-tested. */
export function moduleNav(clientModules: ClientModule[], b: Bootstrap | undefined): NavEntry[] {
  const on = new Set(b?.modules.filter((m) => m.enabled).map((m) => m.key));
  return clientModules
    .filter((m) => on.has(m.key))
    .flatMap((m) => (m.nav ?? []).map((n) => ({ ...n, moduleKey: m.key })))
    .filter(allowed(b));
}

export const adminNav = (b: Bootstrap | undefined) => ADMIN_NAV.filter(allowed(b));
export const coreNav = (b: Bootstrap | undefined) => CORE_NAV.filter(allowed(b));
