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

/** RBAC "own-class": teachers see only the students of sections they are class teacher of. */
let t: TestApp;
let admin: string;
let classTeacher: string;
let otherTeacher: string;
let teacherUserId: string;
let sec8A: string;
let sec8B: string;
const ids: Record<string, string> = {};

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacherUserId = tUser.id;
  classTeacher = (await login(t.app, tUser.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  await api('POST', '/academic-years', admin, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '8', sections: ['A', 'B'] }],
  });
  const c8 = (await api('GET', '/academics/classes', admin)).json().data[0];
  sec8A = c8.sections[0].id;
  sec8B = c8.sections[1].id;

  for (const [name, sectionId] of [
    ['Aarav', sec8A],
    ['Bhavya', sec8A],
    ['Chirag', sec8B],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'male', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000022222', relation: 'father' }],
      enrollment: { sectionId },
    });
    ids[name] = res.json().id;
  }

  // The teacher is on staff, linked to their login, and class teacher of 8-A.
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Meena', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: teacherUserId } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [sec8A] });
  ids.staff = staff.id;
});
afterAll(() => t.close());

const names = async (token: string, query = '') =>
  ((await api('GET', `/students${query}`, token)).json().data as Array<{ name: string }>).map(
    (s) => s.name,
  );

describe('own class', () => {
  it('a class teacher sees only their own section, and the response says so', async () => {
    const res = (await api('GET', '/students', classTeacher)).json();
    expect(res.data.map((s: { name: string }) => s.name)).toEqual(['Aarav', 'Bhavya']);
    expect(res.scope).toEqual({ kind: 'own-class', sections: [{ id: sec8A, label: 'Class 8-A' }] });
    // Filters can't widen it.
    expect(await names(classTeacher, `?sectionId=${sec8B}`)).toEqual([]);
    expect(await names(classTeacher, '?q=chirag')).toEqual([]);
  });

  it('students outside the class are "not found", not "forbidden"', async () => {
    expect((await api('GET', `/students/${ids.Aarav}`, classTeacher)).statusCode).toBe(200);
    expect((await api('GET', `/students/${ids.Chirag}`, classTeacher)).statusCode).toBe(404);
  });

  it('a teacher with no class sees nobody; admins see everyone', async () => {
    const other = (await api('GET', '/students', otherTeacher)).json();
    expect(other).toMatchObject({ total: 0, scope: { kind: 'own-class', sections: [] } });
    const all = (await api('GET', '/students', admin)).json();
    expect(all.scope.kind).toBe('all');
    expect(all.total).toBe(3);
  });

  it('teachers still cannot change students', async () => {
    const res = await api('PATCH', `/students/${ids.Aarav}`, classTeacher, { firstName: 'X' });
    expect(res.statusCode).toBe(403);
  });

  it('switching the staff module off removes own-class access', async () => {
    await setModule(t, 'staff', false);
    expect(await names(classTeacher)).toEqual([]);
    await setModule(t, 'staff', true);
    expect(await names(classTeacher)).toEqual(['Aarav', 'Bhavya']);
  });

  it('a teacher who has left loses access even before their login is touched', async () => {
    await t.db.staff.update({ where: { id: ids.staff }, data: { status: 'left' } });
    expect(await names(classTeacher)).toEqual([]);
    await t.db.staff.update({ where: { id: ids.staff }, data: { status: 'active' } });
  });
});

describe('subject teachers', () => {
  let maths: string;
  let otherStaff: string;
  let otherUserId: string;

  beforeAll(async () => {
    maths = (
      await api('POST', '/academics/subjects', admin, { code: 'MATH', name: 'Mathematics' })
    ).json().id;
    const c8 = (await api('GET', '/academics/classes', admin)).json().data[0];
    await api('PUT', `/academics/classes/${c8.id}/subjects`, admin, {
      subjects: [{ subjectId: maths }],
    });
    // The "other" teacher gets a staff record linked to their login.
    otherUserId = (
      await t.db.user.findFirstOrThrow({
        where: { roles: { some: { role: { key: 'teacher' } } }, id: { not: teacherUserId } },
        orderBy: { createdAt: 'desc' },
      })
    ).id;
    const s = (
      await api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'TGT' })
    ).json();
    await t.db.staff.update({ where: { id: s.id }, data: { userId: otherUserId } });
    otherStaff = s.id;
  });

  it('teaching a subject in a section gives own-class access to it', async () => {
    const res = await api('PUT', `/staff/${otherStaff}/subjects`, admin, {
      assignments: [{ sectionId: sec8B, subjectId: maths }],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().teaches).toEqual([
      expect.objectContaining({
        sectionLabel: 'Class 8-B',
        subjectCode: 'MATH',
        yearLabel: '2026-27',
      }),
    ]);
    expect(await names(otherTeacher)).toEqual(['Chirag']);
    const list = (await api('GET', '/students', otherTeacher)).json();
    expect(list.scope.sections).toEqual([{ id: sec8B, label: 'Class 8-B' }]);
  });

  it('a class teacher who also teaches elsewhere sees both', async () => {
    const res = await api('PUT', `/staff/${ids.staff}/subjects`, admin, {
      assignments: [{ sectionId: sec8A, subjectId: maths }],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await names(classTeacher)).toEqual(['Aarav', 'Bhavya']);
  });

  it('one teacher per subject per section, and only subjects the class takes', async () => {
    const clash = await api('PUT', `/staff/${ids.staff}/subjects`, admin, {
      assignments: [{ sectionId: sec8B, subjectId: maths }],
    });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().detail).toBe('Class 8-B MATH is already taught by Ravi.');

    const eng = (
      await api('POST', '/academics/subjects', admin, { code: 'ENG', name: 'English' })
    ).json().id;
    const notTaken = await api('PUT', `/staff/${otherStaff}/subjects`, admin, {
      assignments: [{ sectionId: sec8B, subjectId: eng }],
    });
    expect(notTaken.statusCode).toBe(409);
    expect(notTaken.json().detail).toContain("doesn't take that subject");
  });

  it('removing the subject removes the access', async () => {
    await api('PUT', `/staff/${otherStaff}/subjects`, admin, { assignments: [] });
    expect(await names(otherTeacher)).toEqual([]);
  });
});

describe('global search', () => {
  const search = async (token: string, q: string) =>
    (await api('GET', `/search?q=${encodeURIComponent(q)}`, token)).json().data as Array<{
      type: string;
      title: string;
      path: string;
    }>;

  it('finds students and staff for the office', async () => {
    const hits = await search(admin, 'aarav');
    expect(hits).toEqual([
      expect.objectContaining({ type: 'student', title: 'Aarav', path: `/students/${ids.Aarav}` }),
    ]);
    expect((await search(admin, 'meena')).map((h) => h.type)).toEqual(['staff']);
  });

  it('teachers only find students in their own classes, and no staff', async () => {
    expect((await search(classTeacher, 'aarav')).map((h) => h.title)).toEqual(['Aarav']);
    expect(await search(classTeacher, 'chirag')).toEqual([]);
    expect(await search(classTeacher, 'meena')).toEqual([]);
  });

  it('switched-off modules are not searched', async () => {
    await setModule(t, 'staff', false);
    expect(await search(admin, 'meena')).toEqual([]);
    await setModule(t, 'staff', true);
  });
});
