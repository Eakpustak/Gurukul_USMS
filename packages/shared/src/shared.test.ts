import { describe, expect, it } from 'vitest';
import { CORE_PERMISSIONS, PERMISSION_KEY_RE, ROLE_KEYS, SYSTEM_ROLES } from './permissions.js';
import { LoginBodySchema, PasswordSchema } from './schemas/auth.js';
import { ACADEMICS_PERMISSIONS, classLabel, standardLadder } from './schemas/academics.js';
import { FlagKeySchema, ModuleKeySchema } from './schemas/modules.js';

describe('permissions', () => {
  it('core permission keys are module:resource:action', () => {
    for (const k of Object.values(CORE_PERMISSIONS)) expect(k).toMatch(PERMISSION_KEY_RE);
  });
  it('seed matrix covers every role exactly once and only grants known core permissions', () => {
    expect(SYSTEM_ROLES.map((r) => r.key).sort()).toEqual([...ROLE_KEYS].sort());
    const known = new Set<string>([
      ...Object.values(CORE_PERMISSIONS),
      ...Object.values(ACADEMICS_PERMISSIONS),
    ]);
    for (const r of SYSTEM_ROLES) {
      if (r.grants === '*') continue;
      for (const g of r.grants)
        expect(known.has(g.permission), `${r.key} → ${g.permission}`).toBe(true);
    }
  });
  it('only Super Admin gets the wildcard (no accidental god roles)', () => {
    expect(SYSTEM_ROLES.filter((r) => r.grants === '*').map((r) => r.key)).toEqual(['super_admin']);
  });
  it('principal can read the audit log but not manage modules (RBAC.md §3)', () => {
    const p = SYSTEM_ROLES.find((r) => r.key === 'principal')!;
    const perms = p.grants === '*' ? [] : p.grants.map((g) => g.permission);
    expect(perms).toContain(CORE_PERMISSIONS.auditRead);
    expect(perms).not.toContain(CORE_PERMISSIONS.moduleManage);
  });
});

describe('schemas', () => {
  it('login lower-cases email', () => {
    expect(LoginBodySchema.parse({ email: 'A@B.IN', password: 'x' }).email).toBe('a@b.in');
  });
  it('passwords need 10+ chars', () => {
    expect(PasswordSchema.safeParse('short').success).toBe(false);
    expect(PasswordSchema.safeParse('long enough pw').success).toBe(true);
  });
  it('module and flag keys', () => {
    expect(ModuleKeySchema.safeParse('core.audit').success).toBe(true);
    expect(ModuleKeySchema.safeParse('Fees').success).toBe(false);
    expect(FlagKeySchema.safeParse('fees.online_payments').success).toBe(true);
    expect(FlagKeySchema.safeParse('fees').success).toBe(false);
  });
});

describe('settings', () => {
  it('default academic year runs April → March', async () => {
    const { defaultAcademicYear } = await import('./schemas/settings.js');
    expect(defaultAcademicYear(new Date('2026-11-22T00:00:00Z'))).toEqual({
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(defaultAcademicYear(new Date('2027-02-10T00:00:00Z')).label).toBe('2026-27');
    expect(defaultAcademicYear(new Date('2099-04-01T00:00:00Z')).label).toBe('2099-00');
  });
});

describe('academics', () => {
  it('standard ladder is Nursery → 12 with streams in 11–12', () => {
    const l = standardLadder({});
    expect(l.slice(0, 4)).toEqual([
      { name: 'Nursery', stream: null },
      { name: 'LKG', stream: null },
      { name: 'UKG', stream: null },
      { name: '1', stream: null },
    ]);
    expect(l.filter((c) => c.name === '11').map((c) => c.stream)).toEqual([
      'science',
      'commerce',
      'arts',
    ]);
    expect(l).toHaveLength(3 + 10 + 6);
  });
  it('labels read naturally', () => {
    expect(classLabel('8', null)).toBe('Class 8');
    expect(classLabel('11', 'science')).toBe('Class 11 Science');
    expect(classLabel('UKG', null)).toBe('UKG');
  });
});
