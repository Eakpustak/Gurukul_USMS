import { describe, expect, it } from 'vitest';
import { SYSTEM_ROLES, type Bootstrap, type RoleKey } from '@usms/shared';
import { clientModules } from '../../modules/_registry.gen';
import { adminNav, bottomNav, cardNav, coreNav, currentEntry, moduleNav, navGroups } from './nav';
import { roleLabel } from './roles';
import { defineClientModule } from '../module-kit';

const boot = (enabled: boolean, permissions: string[]): Bootstrap => ({
  user: {
    id: '1',
    name: 'A',
    email: null,
    roles: [],
    theme: 'dark',
    locale: 'en',
    mustChangePassword: false,
    twoStep: { enabled: false, required: false, dueAt: null },
  },
  modules: [
    {
      key: 'demo',
      name: 'Demo',
      group: 'engagement',
      icon: 'lamp',
      version: '0.1.0',
      enabled,
      readOnly: false,
    },
  ],
  flags: {},
  permissions,
  billing: null,
  settings: {
    school: { name: 'S', code: 's' },
    parentLanguages: [],
    colours: null,
    lightShade: 'soft',
    academicYear: null,
  },
});
const demo = defineClientModule({
  key: 'demo',
  nav: [{ label: 'Demo', icon: 'lamp', to: '/demo', permission: 'demo:thought:read' }],
});

describe('nav', () => {
  it('shows a module nav item only when the module is on and the user may see it', () => {
    expect(moduleNav([demo], boot(true, ['demo:thought:read']))).toHaveLength(1);
    expect(moduleNav([demo], boot(false, ['demo:thought:read']))).toHaveLength(0);
    expect(moduleNav([demo], boot(true, []))).toHaveLength(0);
  });
  it('scoped permissions still count', () => {
    expect(moduleNav([demo], boot(true, ['demo:thought:read:own-class']))).toHaveLength(1);
  });
  it('admin nav is permission-gated', () => {
    expect(adminNav(boot(true, ['system:module:read'])).map((n) => n.label)).toEqual(['Modules']);
  });
});

/** Everything on, with a role's own permissions as the API sends them. */
const as = (role: RoleKey, off: string[] = []): Bootstrap => {
  const { grants } = SYSTEM_ROLES.find((r) => r.key === role)!;
  const all = SYSTEM_ROLES.flatMap((r) => (r.grants === '*' ? [] : r.grants));
  const b = boot(true, []);
  return {
    ...b,
    user: { ...b.user, roles: [role] },
    permissions:
      grants === '*'
        ? [...new Set(all.map((g) => g.permission))]
        : grants.map((g) => (g.scope === 'all' ? g.permission : `${g.permission}:${g.scope}`)),
    modules: clientModules.map((m) => ({
      ...b.modules[0]!,
      key: m.key,
      group: 'campus',
      enabled: !off.includes(m.key),
    })),
  };
};
const barOf = (b: Bootstrap) => {
  const pages = [...coreNav(b), ...moduleNav(clientModules, b), ...adminNav(b)];
  return bottomNav(pages, cardNav(clientModules, b), b).map((p) => p.label);
};

describe('phone bar (UX-006)', () => {
  it.each<[RoleKey, string[]]>([
    ['super_admin', ['Students', 'Attendance', 'Fees']],
    ['principal', ['Students', 'Attendance', 'Fees']],
    ['admin_staff', ['Students', 'Admissions', 'Visitors']],
    ['accountant', ['Fee counter', 'Fees', 'Expenses']],
    ['teacher', ['Attendance', 'Homework', 'Class diary']],
    ['class_teacher', ['Attendance', 'Homework', 'Class diary']],
    ['librarian', ['Library books', 'Notices', 'Calendar']],
    ['school_nurse', ['Health', 'Notices', 'Calendar']],
    ['warden', ['Hostel', 'Notices', 'Calendar']],
    ['store_keeper', ['Inventory', 'Notices', 'Calendar']],
    ['transport_incharge', ['Transport', 'Notices', 'Calendar']],
    ['gate_security', ['Visitors', 'Notices', 'Calendar']],
    ['parent', ['Diary', 'Homework', 'Notices']],
  ])('%s gets Home and their daily places', (role, places) => {
    expect(barOf(as(role))).toEqual(['Home', ...places]);
  });
  it('fills a place whose module is off', () => {
    expect(barOf(as('teacher', ['diary']))).toEqual(['Home', 'Attendance', 'Homework', 'Notices']);
    expect(barOf(as('parent', ['diary', 'homework']))).toEqual(['Home', 'Notices', 'Events']);
  });
  it("opens a parent's Diary and Homework on pages of their own, not down the home (#87)", () => {
    const cards = cardNav(clientModules, as('parent'));
    expect(cards.map((c) => [c.label, c.to, c.hash])).toEqual([
      ['Diary', '/family/diary.child', undefined],
      ['Homework', '/family/homework.child', undefined],
    ]);
  });
});

describe('menu groups (UX-005)', () => {
  it('keeps pages about the person on their profile, not in the menu (#77)', () => {
    const b = as('teacher');
    const mods = moduleNav(clientModules, b);
    expect(mods.filter((m) => m.own).map((m) => m.label)).toEqual([
      'My payslips',
      'My service book',
    ]);
    const labels = navGroups(mods, adminNav(b)).flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain('My payslips');
    expect(labels).not.toContain('My service book');
  });
  it('puts every page in one group, in menu order, and drops empty groups', () => {
    const b = boot(true, ['demo:thought:read', 'system:module:read']);
    const groups = navGroups(moduleNav([demo], b), adminNav(b));
    expect(groups.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Messages', ['Demo']],
      ['Setup', ['Modules']],
    ]);
  });
  it('finds the page you are on by its longest address', () => {
    const at = (to: string) => ({ label: to, icon: '', to });
    const entries = [at('/payroll'), at('/payroll/my'), at('/library')];
    expect(currentEntry('/payroll/my', entries)?.to).toBe('/payroll/my');
    expect(currentEntry('/payroll/runs', entries)?.to).toBe('/payroll');
    expect(currentEntry('/library-books', entries)).toBeUndefined();
  });

  it('keeps an item lit on the other pages that belong to it', () => {
    const fees = { label: 'Fees', icon: '', to: '/fees/structure', pages: ['/fees'] };
    const desk = { label: 'Desk', icon: '', to: '/fees/collect', pages: ['/fees/receipts'] };
    expect(currentEntry('/fees/year-end', [fees, desk])).toBe(fees);
    expect(currentEntry('/fees/receipts/1', [fees, desk])).toBe(desk);
    expect(currentEntry('/fees/receipts/1', [fees])).toBe(fees);
  });
});

describe('role names (UX-021)', () => {
  it('says every role as the school does, and never a key', () => {
    for (const r of SYSTEM_ROLES) expect(roleLabel(r.key)).toBe(r.name);
    expect(roleLabel('exam_head')).toBe('Exam head');
  });
});
