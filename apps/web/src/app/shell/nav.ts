import {
  ATTENDANCE_PERMISSIONS,
  CORE_PERMISSIONS,
  FEES_PERMISSIONS,
  HEALTH_PERMISSIONS,
  HOSTEL_PERMISSIONS,
  INVENTORY_PERMISSIONS,
  LIBRARY_BOOKS_PERMISSIONS,
  STUDENTS_PERMISSIONS,
  TRANSPORT_PERMISSIONS,
  VISITORS_PERMISSIONS,
  isStaffRole,
  type Bootstrap,
  type ModuleGroup,
} from '@usms/shared';
import type { ClientModule, ClientNavItem } from '../module-kit';
import { hasPermission } from '../../lib/bootstrap';

export interface NavEntry extends ClientNavItem {
  moduleKey?: string;
  group?: ModuleGroup;
  /** A card on the parent home, by its id. */
  hash?: string;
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
  const on = new Map(b?.modules.filter((m) => m.enabled).map((m) => [m.key, m.group]));
  return clientModules
    .filter((m) => on.has(m.key))
    .flatMap((m) => (m.nav ?? []).map((n) => ({ ...n, moduleKey: m.key, group: on.get(m.key) })))
    .filter(allowed(b));
}

export const adminNav = (b: Bootstrap | undefined) => ADMIN_NAV.filter(allowed(b));

/** Parents and students only: their home is the family page, not the staff dashboard. */
export const isPortal = (roles: readonly string[] | undefined) =>
  Boolean(roles?.length) && !roles!.some(isStaffRole);

const FAMILY_HOME: NavEntry = { label: 'Home', icon: 'house', to: '/family' };
export const coreNav = (b: Bootstrap | undefined) =>
  CORE_NAV.filter(allowed(b)).map((n) =>
    n.to === '/' && isPortal(b?.user.roles) ? FAMILY_HOME : n,
  );

/** The item a page belongs to: the longest address (its own or one of its `pages`) it starts with. */
export function currentEntry(path: string, entries: NavEntry[]): NavEntry | undefined {
  const fit = (e: NavEntry) =>
    Math.max(
      0,
      ...[e.to, ...(e.pages ?? [])]
        .filter((to) => path === to || path.startsWith(`${to}/`))
        .map((to) => to.length),
    );
  return entries.filter(fit).sort((a, b) => fit(b) - fit(a))[0];
}

/** The router lights a link on its own address only; this does it for the item's other pages. */
export const litWhen = (here: boolean) =>
  here ? ({ 'data-status': 'active', 'aria-current': 'page' } as const) : {};

export interface NavGroup {
  label: string;
  items: NavEntry[];
}

/** The menu's headings in a school's own words, in menu order (UX-005). */
const GROUPS: Array<[label: string, from: ModuleGroup[]]> = [
  ['Students', ['lifecycle']],
  ['Academics', ['academics']],
  ['People', ['people']],
  ['Money', ['money']],
  ['Campus', ['campus']],
  ['Messages', ['comms', 'engagement']],
  ['Reports', ['insight']],
  ['Setup', ['tools', 'core']],
];

export function navGroups(modules: NavEntry[], admin: NavEntry[]): NavGroup[] {
  return GROUPS.map(([label, from]) => ({
    label,
    items: [
      // Pages about the person themselves live on their profile (#77).
      ...modules.filter((m) => !m.own && from.includes(m.group ?? 'tools')),
      ...(label === 'Setup' ? admin : []),
    ],
  })).filter((g) => g.items.length);
}

/** Cards of the parent home that get a place in the phone bar. */
export function cardNav(clientModules: ClientModule[], b: Bootstrap | undefined): NavEntry[] {
  const on = new Set(b?.modules.filter((m) => m.enabled).map((m) => m.key));
  return (
    clientModules
      .filter((m) => on.has(m.key))
      .flatMap((m) => Object.entries(m.childCards ?? {}))
      .filter(([, c]) => c.quick && allowed(b)(c))
      .sort(([, a], [, z]) => a.order - z.order)
      // Its own page, not a jump down the home (#87).
      .map(([id, c]) => ({ ...c.quick!, to: `${FAMILY_HOME.to}/${id}` }))
  );
}

/**
 * Three daily places after Home, by what the person may do and never by role name. The first job
 * that fits comes first, so order matters: the most senior, then money, office, teaching, desks.
 */
const JOBS: Array<[permission: string, places: string[]]> = [
  [CORE_PERMISSIONS.auditRead, ['/students', '/attendance', '/fees/structure']],
  [FEES_PERMISSIONS.structureWrite, ['/fees/collect', '/fees/structure', '/expenses']],
  [STUDENTS_PERMISSIONS.studentManage, ['/students', '/admissions', '/visitors']],
  [ATTENDANCE_PERMISSIONS.mark, ['/attendance', '/homework', '/diary']],
  [LIBRARY_BOOKS_PERMISSIONS.loanManage, ['/library-books']],
  [HEALTH_PERMISSIONS.visitRecord, ['/student-health']],
  [HOSTEL_PERMISSIONS.rollCallTake, ['/hostel']],
  [INVENTORY_PERMISSIONS.stockManage, ['/inventory']],
  [TRANSPORT_PERMISSIONS.manage, ['/transport']],
  [VISITORS_PERMISSIONS.record, ['/visitors']],
];
const FOR_EVERYONE = ['/notices', '/calendar', '/events'];

/** The phone bar: Home and three places. A place whose module is off makes room for the next. */
export function bottomNav(
  pages: NavEntry[],
  cards: NavEntry[],
  b: Bootstrap | undefined,
): NavEntry[] {
  const home = pages.find((p) => p.to === '/' || p.to === FAMILY_HOME.to);
  const wanted = isPortal(b?.user.roles)
    ? []
    : JOBS.filter(([p]) => hasPermission(b?.permissions, p)).flatMap(([, places]) => places);
  const places = [...wanted, ...FOR_EVERYONE]
    .map((to) => pages.find((p) => p.to === to))
    .filter((p) => p !== undefined);
  return [
    ...(home ? [{ ...home, label: 'Home', icon: 'house' }] : []),
    ...new Set([...(isPortal(b?.user.roles) ? cards : []), ...places]),
  ].slice(0, 4);
}
