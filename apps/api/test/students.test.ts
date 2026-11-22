import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let admin: string;
let staff: string;
let accountant: string;
let teacher: string;
let secA: string;
let secB: string;

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'academics', true);
  await setModule(t, 'students', true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  staff = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
});
afterAll(() => t.close());

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const admission = (over: Record<string, unknown> = {}) => ({
  student: { firstName: 'Aarav', lastName: 'Sharma', gender: 'male', dob: '2014-06-10' },
  guardians: [{ name: 'Rohit Sharma', phone: '+91 98765 43210', relation: 'father' }],
  enrollment: { sectionId: secA, rollNo: 1 },
  ...over,
});

describe('students — setup', () => {
  it('refuses admission before an academic year exists', async () => {
    const res = await api('POST', '/students', admin, {
      ...admission(),
      enrollment: { sectionId: '01890000-0000-7000-8000-000000000000' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('creates a year and Class 8 with sections A and B', async () => {
    await api('POST', '/academic-years', admin, {
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    await api('POST', '/academics/classes/quick-setup', admin, {
      classes: [{ name: '8', sections: ['A', 'B'] }],
    });
    const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
    secA = cls.sections[0].id;
    secB = cls.sections[1].id;
    expect(cls.label).toBe('Class 8');
  });
});

describe('students — admission', () => {
  let first: string;

  it('admits with an automatic admission no., a guardian and a section; audit holds no PII', async () => {
    const res = await api('POST', '/students', staff, admission());
    expect(res.statusCode, res.body).toBe(201);
    const s = res.json();
    first = s.id;
    expect(s).toMatchObject({ admissionNo: '1', name: 'Aarav Sharma', status: 'active' });
    expect(s.guardians[0]).toMatchObject({ phone: '9876543210', isPrimary: true });
    expect(s.placements[0]).toMatchObject({ classLabel: 'Class 8', sectionName: 'A', rollNo: 1 });

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'students.student.admit', entityId: first },
    });
    const text = JSON.stringify(audit?.after);
    expect(text).toContain('Class 8-A');
    expect(text).not.toContain('2014-06-10');
    expect(text).not.toContain('9876543210');
  });

  it('links siblings through the same guardian (same phone and name)', async () => {
    const res = await api(
      'POST',
      '/students',
      staff,
      admission({
        student: { firstName: 'Diya', lastName: 'Sharma', gender: 'female', dob: '2016-02-01' },
        guardians: [{ name: 'rohit sharma', phone: '9876543210', relation: 'father' }],
        enrollment: { sectionId: secB, rollNo: 1 },
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    const s = res.json();
    expect(s.admissionNo).toBe('2');
    expect(s.guardians[0].siblings).toEqual([
      { id: first, name: 'Aarav Sharma', admissionNo: '1' },
    ]);
    expect(await t.db.guardian.count()).toBe(1);
  });

  it('rejects a taken roll no., a used admission no. and a full Aadhaar', async () => {
    const roll = await api(
      'POST',
      '/students',
      staff,
      admission({ student: { firstName: 'Kabir', gender: 'male', dob: '2014-01-01' } }),
    );
    expect(roll.statusCode).toBe(409);
    expect(roll.json().detail).toBe("Roll no. 1 in Class 8-A is already Aarav Sharma's.");

    const dup = await api(
      'POST',
      '/students',
      staff,
      admission({ admissionNo: '1', enrollment: { sectionId: secA } }),
    );
    expect(dup.statusCode).toBe(409);

    const aadhaar = await api(
      'POST',
      '/students',
      staff,
      admission({
        student: {
          firstName: 'Kabir',
          gender: 'male',
          dob: '2014-01-01',
          aadhaarLast4: '1234 5678 9012',
        },
        enrollment: { sectionId: secA },
      }),
    );
    expect(aadhaar.statusCode).toBe(400);
    expect(await t.db.student.count()).toBe(2);
  });
});

describe('students — list, search and filters', () => {
  const ids = async (query: string, token = admin) =>
    ((await api('GET', `/students${query}`, token)).json().data as Array<{ name: string }>).map(
      (s) => s.name,
    );

  it('searches by name, admission no. and guardian phone', async () => {
    expect(await ids('?q=diya')).toEqual(['Diya Sharma']);
    expect(await ids('?q=aarav%20sharma')).toEqual(['Aarav Sharma']);
    expect(await ids('?q=43210')).toEqual(['Aarav Sharma', 'Diya Sharma']);
  });

  it('filters by section, and pages', async () => {
    expect(await ids(`?sectionId=${secB}`)).toEqual(['Diya Sharma']);
    const page = (await api('GET', '/students?pageSize=1&page=2', admin)).json();
    expect(page).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(page.data[0].placement.classLabel).toBe('Class 8');
  });
});

describe('students — changes', () => {
  const id = async (name: string) =>
    (await api('GET', `/students?q=${encodeURIComponent(name)}&status=all`, admin)).json().data[0]
      .id as string;

  it('moves a student to another section', async () => {
    const res = await api('PUT', `/students/${await id('Aarav')}/enrollment`, staff, {
      sectionId: secB,
      rollNo: 2,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().placements[0]).toMatchObject({ sectionName: 'B', rollNo: 2 });
  });

  it('marks a student as left: hidden by default, kept in the register', async () => {
    const diya = await id('Diya');
    const res = await api('PATCH', `/students/${diya}`, staff, { status: 'left' });
    expect(res.json().status).toBe('left');
    expect(res.json().placements[0].status).toBe('left');
    const active = (await api('GET', '/students', admin)).json().data;
    expect(active.map((s: { name: string }) => s.name)).toEqual(['Aarav Sharma']);
    // Undo for the next tests.
    await api('PATCH', `/students/${diya}`, staff, { status: 'active' });
  });

  it('adds a second guardian, makes them primary, and refuses to remove the last one', async () => {
    const aarav = await id('Aarav');
    const add = await api('POST', `/students/${aarav}/guardians`, staff, {
      name: 'Meera Sharma',
      phone: '9123456780',
      relation: 'mother',
    });
    expect(add.statusCode, add.body).toBe(200);
    const mother = add.json().guardians.find((g: { name: string }) => g.name === 'Meera Sharma');
    expect(mother.isPrimary).toBe(false);

    const primary = await api('PATCH', `/students/${aarav}/guardians/${mother.id}`, staff, {
      isPrimary: true,
    });
    expect(primary.json().guardians[0]).toMatchObject({ name: 'Meera Sharma', isPrimary: true });

    const father = primary.json().guardians[1];
    const rm = await api('DELETE', `/students/${aarav}/guardians/${father.id}`, staff);
    expect(rm.json().guardians.map((g: { name: string }) => g.name)).toEqual(['Meera Sharma']);
    const last = await api('DELETE', `/students/${aarav}/guardians/${mother.id}`, staff);
    expect(last.statusCode).toBe(409);
  });

  it('finds guardians by phone for sibling linking', async () => {
    const res = await api('GET', '/students/guardians?phone=91234%2056780', staff);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data[0]).toMatchObject({ name: 'Meera Sharma' });
  });
});

describe('students — protects the register', () => {
  it("won't delete a section that has students in it", async () => {
    const res = await api('DELETE', `/academics/sections/${secB}`, admin);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain('has students enrolled');
  });

  it('accountant can view but not admit; a teacher with no class sees nobody', async () => {
    expect((await api('GET', '/students', accountant)).statusCode).toBe(200);
    expect((await api('POST', '/students', accountant, admission())).statusCode).toBe(403);
    const mine = (await api('GET', '/students', teacher)).json();
    expect(mine).toMatchObject({ total: 0, scope: { kind: 'own-class', sections: [] } });
  });
});

describe('students — admission numbering', () => {
  const numbering = (payload: object) =>
    api('PUT', '/settings/numbering/admission', admin, payload);
  const admitBlank = async (firstName: string) => {
    const res = await api('POST', '/students', staff, {
      student: { firstName, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent ${firstName}`, phone: '9000011111', relation: 'mother' }],
      enrollment: { sectionId: secA },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().admissionNo as string;
  };

  it('rejects patterns that would not work', async () => {
    const res = await numbering({ pattern: 'ADM-', reset: 'never' });
    expect(res.statusCode).toBe(400);
    const yearly = await numbering({ pattern: 'A{SEQ}', reset: 'yearly' });
    expect(yearly.json().errors[0].message).toContain('need the year');
  });

  it('uses the school’s format, skips numbers typed by hand, and can continue from a number', async () => {
    const set = await numbering({ pattern: 'st-{YYYY}-{SEQ:3}', reset: 'yearly' });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().data[0]).toMatchObject({ preview: 'ST-2026-001', nextValue: 1 });

    expect((await api('GET', '/students/next-admission-no', staff)).json().admissionNo).toBe(
      'ST-2026-001',
    );
    expect(await admitBlank('Asha')).toBe('ST-2026-001');

    // Someone types the next number by hand: auto-numbering skips it.
    const manual = await api('POST', '/students', staff, {
      admissionNo: 'ST-2026-002',
      student: { firstName: 'Bela', gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: 'Parent Bela', phone: '9000011112', relation: 'mother' }],
      enrollment: { sectionId: secA },
    });
    expect(manual.statusCode).toBe(201);
    expect(await admitBlank('Chandni')).toBe('ST-2026-003');

    await numbering({ pattern: 'ST-{YYYY}-{SEQ:3}', reset: 'yearly', nextValue: 50 });
    expect(await admitBlank('Damini')).toBe('ST-2026-050');

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'settings.numbering.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit?.after).toMatchObject({ pattern: 'ST-{YYYY}-{SEQ:3}', nextValue: 50 });
  });

  it('never hands out the same number twice, even at the same moment', async () => {
    const got = await Promise.all(['Ela', 'Esha', 'Eva', 'Ekta'].map((n) => admitBlank(n)));
    expect(new Set(got).size).toBe(4);
    expect(got.sort()).toEqual(['ST-2026-051', 'ST-2026-052', 'ST-2026-053', 'ST-2026-054']);
  });
});
