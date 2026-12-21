import { describe, expect, it } from 'vitest';
import { CORE_PERMISSIONS, PERMISSION_KEY_RE, ROLE_KEYS, SYSTEM_ROLES } from './permissions.js';
import { LoginBodySchema, PasswordSchema } from './schemas/auth.js';
import { NotificationLinkSchema, familyLink } from './schemas/notifications.js';
import { ACADEMICS_PERMISSIONS, classLabel, standardLadder } from './schemas/academics.js';
import { STUDENTS_PERMISSIONS } from './schemas/students.js';
import { DATA_TOOLS_PERMISSIONS } from './schemas/data-tools.js';
import { STAFF_PERMISSIONS } from './schemas/staff.js';
import { ATTENDANCE_PERMISSIONS, attendancePercent, emptyCounts } from './schemas/attendance.js';
import { COMMUNICATION_PERMISSIONS } from './schemas/communication.js';
import { EVENTS_PERMISSIONS } from './schemas/events.js';
import { FEES_PERMISSIONS } from './schemas/fees.js';
import { EXAMS_PERMISSIONS } from './schemas/exams.js';
import { TIMETABLE_PERMISSIONS } from './schemas/timetable.js';
import { HOMEWORK_PERMISSIONS } from './schemas/homework.js';
import { LIBRARY_PERMISSIONS } from './schemas/library.js';
import { DIARY_PERMISSIONS } from './schemas/diary.js';
import { ADMISSIONS_PERMISSIONS } from './schemas/admissions.js';
import { STAFF_LEAVE_PERMISSIONS } from './schemas/leave.js';
import { CERTIFICATES_PERMISSIONS } from './schemas/certificates.js';
import { RTE_PERMISSIONS } from './schemas/rte.js';
import { TRANSPORT_PERMISSIONS } from './schemas/transport.js';
import { VISITORS_PERMISSIONS } from './schemas/visitors.js';
import { HEALTH_PERMISSIONS } from './schemas/health.js';
import { LIBRARY_BOOKS_PERMISSIONS } from './schemas/library-books.js';
import { HOSTEL_PERMISSIONS } from './schemas/hostel.js';
import { INVENTORY_PERMISSIONS } from './schemas/inventory.js';
import { PAYROLL_PERMISSIONS } from './schemas/payroll.js';
import { PRIVACY_PERMISSIONS } from './schemas/privacy.js';
import { EXPENSES_PERMISSIONS } from './schemas/expenses.js';
import { STAFF_ATTENDANCE_PERMISSIONS } from './schemas/staff-attendance.js';
import { SERVICE_BOOK_PERMISSIONS } from './schemas/service-book.js';
import { REPORTS_PERMISSIONS } from './schemas/reports.js';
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
      ...Object.values(STUDENTS_PERMISSIONS),
      ...Object.values(DATA_TOOLS_PERMISSIONS),
      ...Object.values(STAFF_PERMISSIONS),
      ...Object.values(ATTENDANCE_PERMISSIONS),
      ...Object.values(COMMUNICATION_PERMISSIONS),
      ...Object.values(EVENTS_PERMISSIONS),
      ...Object.values(FEES_PERMISSIONS),
      ...Object.values(EXAMS_PERMISSIONS),
      ...Object.values(TIMETABLE_PERMISSIONS),
      ...Object.values(HOMEWORK_PERMISSIONS),
      ...Object.values(LIBRARY_PERMISSIONS),
      ...Object.values(DIARY_PERMISSIONS),
      ...Object.values(STAFF_LEAVE_PERMISSIONS),
      ...Object.values(ADMISSIONS_PERMISSIONS),
      ...Object.values(CERTIFICATES_PERMISSIONS),
      ...Object.values(RTE_PERMISSIONS),
      ...Object.values(TRANSPORT_PERMISSIONS),
      ...Object.values(VISITORS_PERMISSIONS),
      ...Object.values(HEALTH_PERMISSIONS),
      ...Object.values(LIBRARY_BOOKS_PERMISSIONS),
      ...Object.values(HOSTEL_PERMISSIONS),
      ...Object.values(INVENTORY_PERMISSIONS),
      ...Object.values(PAYROLL_PERMISSIONS),
      ...Object.values(PRIVACY_PERMISSIONS),
      ...Object.values(EXPENSES_PERMISSIONS),
      ...Object.values(STAFF_ATTENDANCE_PERMISSIONS),
      ...Object.values(SERVICE_BOOK_PERMISSIONS),
      ...Object.values(REPORTS_PERMISSIONS),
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

describe('board starters', () => {
  it('each board uses every code once and only valid stages', async () => {
    const { BOARD_STARTERS } = await import('./schemas/subjects.js');
    for (const [board, list] of Object.entries(BOARD_STARTERS)) {
      const codes = list.map((s) => s.code);
      expect(new Set(codes).size, board).toBe(codes.length);
      const names = list.map((s) => s.name.toLowerCase());
      expect(new Set(names).size, board).toBe(names.length);
    }
  });

  it('maps CBSE subjects by stage and stream', async () => {
    const { starterFor } = await import('./schemas/subjects.js');
    const codes = (o: number, stream: 'science' | 'commerce' | 'arts' | null = null) =>
      Object.fromEntries(
        starterFor('cbse', { sortOrder: o, stream }).map((s) => [s.code, s.optional]),
      );
    expect(Object.keys(codes(0))).toContain('LIT'); // Nursery
    expect(codes(10)).toMatchObject({ ENG: false, SCI: false, SST: false, SKT: true }); // Class 8
    const sci11 = codes(13, 'science');
    expect(sci11).toMatchObject({ ENG: false, PHY: false, CHEM: false, MATH: false, BIO: true });
    expect(sci11).not.toHaveProperty('ACC');
    expect(codes(13, 'commerce')).toMatchObject({ ACC: false, BST: false, ECO: false, MATH: true });
    // Unstreamed 11 gets only what every stream shares.
    expect(Object.keys(codes(13)).sort()).toEqual(['ENG', 'HIN', 'PE']);
  });
});

describe('class ordering', () => {
  it('understands common names and Roman numerals', async () => {
    const { defaultSortOrder, classLabel } = await import('./schemas/academics.js');
    expect(defaultSortOrder('Play Group')).toBe(0);
    expect(defaultSortOrder('KG')).toBe(1);
    expect(defaultSortOrder('Sr. KG')).toBe(2);
    expect(defaultSortOrder('VIII')).toBe(10);
    expect(defaultSortOrder('8')).toBe(10);
    expect(defaultSortOrder('Bridge course')).toBe(100);
    expect(classLabel('VIII', null)).toBe('Class VIII');
  });
});

describe('students', () => {
  it('normalises Indian mobiles and refuses a full Aadhaar', async () => {
    const { IndianMobileSchema, AdmissionSchema } = await import('./schemas/students.js');
    expect(IndianMobileSchema.parse('+91 98765-43210')).toBe('9876543210');
    expect(IndianMobileSchema.parse('09876543210')).toBe('9876543210');
    expect(IndianMobileSchema.safeParse('1234567890').success).toBe(false);
    const base = {
      student: { firstName: 'Aarav', gender: 'male', dob: '2018-05-01' },
      guardians: [{ name: 'Rohit', phone: '9876543210', relation: 'father' }],
      enrollment: { sectionId: '01890000-0000-7000-8000-000000000000' },
    };
    expect(AdmissionSchema.safeParse(base).success).toBe(true);
    const full = AdmissionSchema.safeParse({
      ...base,
      student: { ...base.student, aadhaarLast4: '1234 5678 9012' },
    });
    expect(full.success).toBe(false);
    expect(JSON.stringify(full.error?.issues)).toContain('only its last 4 digits');
  });
});

describe('numbering', () => {
  it('formats patterns and rejects unsafe ones', async () => {
    const { formatNumber, patternProblems } = await import('./schemas/numbering.js');
    const y = { label: '2026-27', startYear: 2026 };
    expect(formatNumber('{SEQ}', 7, y)).toBe('7');
    expect(formatNumber('st-{YYYY}-{SEQ:4}', 7, y)).toBe('ST-2026-0007');
    expect(formatNumber('{AY}/{SEQ:3}', 12, y)).toBe('2026-27/012');
    expect(formatNumber('ADM{YY}{SEQ:3}', 5, y)).toBe('ADM26005');
    expect(patternProblems('{SEQ}', 'never')).toEqual([]);
    expect(patternProblems('ADM-', 'never')[0]).toContain('{SEQ}');
    expect(patternProblems('{SEQ}', 'yearly')[0]).toContain('need the year');
    expect(patternProblems('{SEQ} #', 'never')[0]).toContain('Only letters');
    expect(patternProblems('{DATE}-{SEQ}', 'never')[0]).toContain('Unknown token');
  });
});

describe('school calendar', async () => {
  const { isWeeklyOff, closedReason, eachDate, WorkingWeekPutSchema } = await import('./index.js');
  const week = { weeklyOff: [0], offSaturdays: [2, 4] };

  it('knows Sundays and the 2nd/4th Saturdays', () => {
    // November 2026: Saturdays are 7, 14, 21, 28.
    expect(
      ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28'].map((d) => isWeeklyOff(d, week)),
    ).toEqual([false, true, false, true]);
    expect(isWeeklyOff('2026-11-22', week)).toBe(true); // Sunday
    expect(isWeeklyOff('2026-11-23', week)).toBe(false);
  });

  it('a holiday range wins over the week, and dates are inclusive', () => {
    const puja = [{ title: 'Puja vacation', startDate: '2026-10-17', endDate: '2026-10-25' }];
    expect(closedReason('2026-10-25', week, puja)).toEqual({
      kind: 'holiday',
      title: 'Puja vacation',
    });
    expect(closedReason('2026-10-26', week, puja)).toBeNull();
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('rejects a week with no school days', () => {
    expect(
      WorkingWeekPutSchema.safeParse({ weeklyOff: [0, 1, 2, 3, 4, 5, 6], offSaturdays: [] })
        .success,
    ).toBe(false);
  });
});

describe('attendancePercent', () => {
  const c = (o: Partial<ReturnType<typeof emptyCounts>>) => ({ ...emptyCounts(), ...o });
  it('counts late as present, half-day as half, and leaves leave out', () => {
    expect(attendancePercent(c({ present: 2, late: 1, absent: 1 }))).toBe(75);
    expect(attendancePercent(c({ present: 1, half_day: 1 }))).toBe(75);
    expect(attendancePercent(c({ present: 3, leave: 5 }))).toBe(100);
  });
  it('is null when nothing counts yet, and rounds to one decimal', () => {
    expect(attendancePercent(emptyCounts())).toBeNull();
    expect(attendancePercent(c({ leave: 2 }))).toBeNull();
    expect(attendancePercent(c({ present: 2, absent: 1 }))).toBe(66.7);
  });
});

describe('library books — ISBN', () => {
  it('accepts valid ISBN-10 / ISBN-13 and rejects a wrong check digit', async () => {
    const { normaliseIsbn } = await import('./schemas/library-books.js');
    expect(normaliseIsbn('81-7371-505-x')).toBe('817371505X');
    expect(normaliseIsbn('978 93 5290 440 2')).toBe('9789352904402');
    expect(normaliseIsbn('9789352904405')).toBeNull();
    expect(normaliseIsbn('12345')).toBeNull();
  });
});

describe('familyLink (parent notifications open the child and the card)', () => {
  it('names the child and the card, and passes the in-app link check', () => {
    const id = '01a294bc-7afd-74e7-8d84-c86c8de96c5e';
    expect(familyLink('health.child', id)).toBe(`/family?child=${id}#health.child`);
    expect(familyLink('diary.child')).toBe('/family#diary.child');
    expect(familyLink()).toBe('/family');
    expect(NotificationLinkSchema.safeParse(familyLink('health.child', id)).success).toBe(true);
    expect(NotificationLinkSchema.safeParse('//evil.example/x').success).toBe(false);
    expect(NotificationLinkSchema.safeParse('https://evil.example').success).toBe(false);
  });
});
