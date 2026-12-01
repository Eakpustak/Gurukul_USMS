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
let y1: string;
let y2: string;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
});
afterAll(() => t.close());

const api = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(admin), payload });

type Cls = {
  id: string;
  label: string;
  sections: Array<{ id: string; name: string }>;
  subjects: unknown[];
};
const classesOf = async (yearId: string) =>
  (await api('GET', `/academics/classes?yearId=${yearId}`)).json().data as Cls[];
const section = (cs: Cls[], label: string, name = 'A') =>
  cs.find((c) => c.label === label)!.sections.find((s) => s.name === name)!.id;

const ids: Record<string, string> = {};
const admit = async (firstName: string, sectionId: string, rollNo: number) => {
  const res = await api('POST', '/students', {
    student: { firstName, gender: 'female', dob: '2010-01-01' },
    guardians: [
      {
        name: `Parent of ${firstName}`,
        phone: `90000${String(rollNo).padStart(5, '0')}`,
        relation: 'mother',
      },
    ],
    enrollment: { sectionId, rollNo },
  });
  expect(res.statusCode, res.body).toBe(201);
  ids[firstName] = res.json().id;
};

describe('rollover', () => {
  it('sets up 2026-27 with classes and a subject, and an empty 2027-28', async () => {
    y1 = (
      await api('POST', '/academic-years', {
        label: '2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
      })
    ).json().id;
    y2 = (
      await api('POST', '/academic-years', {
        label: '2027-28',
        startDate: '2027-04-01',
        endDate: '2028-03-31',
      })
    ).json().id;
    await api('POST', '/academics/classes/quick-setup', {
      classes: [
        { name: '10', sections: ['A', 'B'] },
        { name: '11', stream: 'science', sections: ['A'] },
        { name: '11', stream: 'commerce', sections: ['A'] },
        { name: '12', stream: 'science', sections: ['A'] },
      ],
    });
    const subj = (
      await api('POST', '/academics/subjects', { code: 'ENG', name: 'English' })
    ).json();
    const c10 = (await classesOf(y1)).find((c) => c.label === 'Class 10')!;
    await api('PUT', `/academics/classes/${c10.id}/subjects`, {
      subjects: [{ subjectId: subj.id }],
    });
    expect(await classesOf(y2)).toEqual([]);
  });

  it('copies classes, sections and subject links forward, and only once', async () => {
    const res = await api('POST', '/academics/rollover', { toYearId: y2 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      classesCreated: 4,
      classesSkipped: 0,
      sectionsCreated: 5,
      subjectLinks: 1,
    });
    const next = await classesOf(y2);
    expect(next.map((c) => c.label)).toEqual([
      'Class 10',
      'Class 11 Commerce',
      'Class 11 Science',
      'Class 12 Science',
    ]);
    expect(next[0]!.subjects).toHaveLength(1);
    const again = await api('POST', '/academics/rollover', { toYearId: y2 });
    expect(again.json()).toMatchObject({ classesCreated: 0, classesSkipped: 4 });
  });

  it('only copies forward', async () => {
    const res = await api('POST', '/academics/rollover', { fromYearId: y2, toYearId: y1 });
    expect(res.statusCode).toBe(409);
  });
});

describe('promotion', () => {
  let from: Cls[];
  let to: Cls[];

  beforeAll(async () => {
    from = await classesOf(y1);
    to = await classesOf(y2);
    await admit('Aarav', section(from, 'Class 10'), 1);
    await admit('Diya', section(from, 'Class 10'), 2);
    await admit('Kabir', section(from, 'Class 10'), 3);
    await admit('Meera', section(from, 'Class 12 Science'), 1);
  });

  it('suggests next steps: a stream must be chosen after Class 10; Class 12 graduates', async () => {
    const p10 = (
      await api(
        'GET',
        `/students/promotion/preview?sectionId=${section(from, 'Class 10')}&toYearId=${y2}`,
      )
    ).json();
    expect(p10.from).toMatchObject({
      classLabel: 'Class 10',
      sectionName: 'A',
      yearLabel: '2026-27',
    });
    expect(p10.nextClassId).toBeNull(); // 11 Science or 11 Commerce
    expect(p10.repeatClassId).toBe(to.find((c) => c.label === 'Class 10')!.id);
    expect(p10.students.map((s: { name: string }) => s.name)).toEqual(['Aarav', 'Diya', 'Kabir']);
    expect(p10.students[0].suggestion).toEqual({ action: 'promote', sectionId: null });

    const p12 = (
      await api(
        'GET',
        `/students/promotion/preview?sectionId=${section(from, 'Class 12 Science')}&toYearId=${y2}`,
      )
    ).json();
    expect(p12.students[0].suggestion.action).toBe('graduate');
  });

  it('refuses a move without a section, a move down, and a fake "repeat"', async () => {
    const base = { fromYearId: y1, toYearId: y2 };
    const noSection = await api('POST', '/students/promotion', {
      ...base,
      items: [{ studentId: ids.Aarav, action: 'promote' }],
    });
    expect(noSection.statusCode).toBe(400);
    expect(noSection.json().detail).toBe('Aarav: choose a class and section');

    const down = await api('POST', '/students/promotion', {
      ...base,
      items: [{ studentId: ids.Meera, action: 'promote', sectionId: section(to, 'Class 10') }],
    });
    expect(down.json().detail).toContain('higher class');

    const fakeRepeat = await api('POST', '/students/promotion', {
      ...base,
      items: [
        { studentId: ids.Diya, action: 'detain', sectionId: section(to, 'Class 11 Science') },
      ],
    });
    expect(fakeRepeat.json().detail).toContain('same class');
    expect(await t.db.enrollment.count({ where: { academicYearId: y2 } })).toBe(0);
  });

  it('promotes, keeps back, closes out, renumbers, and keeps last year’s history', async () => {
    const res = await api('POST', '/students/promotion', {
      fromYearId: y1,
      toYearId: y2,
      renumber: true,
      items: [
        { studentId: ids.Aarav, action: 'promote', sectionId: section(to, 'Class 11 Science') },
        { studentId: ids.Diya, action: 'detain', sectionId: section(to, 'Class 10', 'B') },
        { studentId: ids.Kabir, action: 'leave' },
        { studentId: ids.Meera, action: 'graduate' },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ promoted: 1, detained: 1, left: 1, graduated: 1 });

    const aarav = (await api('GET', `/students/${ids.Aarav}`)).json();
    expect(
      aarav.placements.map(
        (p: { yearLabel: string; classLabel: string; status: string; rollNo: number }) => [
          p.yearLabel,
          p.classLabel,
          p.status,
          p.rollNo,
        ],
      ),
    ).toEqual([
      ['2027-28', 'Class 11 Science', 'active', 1],
      ['2026-27', 'Class 10', 'promoted', 1],
    ]);
    const diya = (await api('GET', `/students/${ids.Diya}`)).json();
    expect(diya.placements[0]).toMatchObject({
      classLabel: 'Class 10',
      sectionName: 'B',
      status: 'active',
    });
    expect((await api('GET', `/students/${ids.Kabir}`)).json().status).toBe('left');
    expect((await api('GET', `/students/${ids.Meera}`)).json().status).toBe('graduated');

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'students.promotion' },
      orderBy: { at: 'desc' },
    });
    expect(audit?.after).toMatchObject({
      from: '2026-27',
      to: '2027-28',
      promoted: 1,
      renumbered: true,
    });
  });

  it('cannot promote the same student twice', async () => {
    const res = await api('POST', '/students/promotion', {
      fromYearId: y1,
      toYearId: y2,
      items: [
        { studentId: ids.Aarav, action: 'promote', sectionId: section(to, 'Class 11 Science') },
      ],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toContain("isn't an active student");
  });

  it('after switching years, the student list shows next year’s classes', async () => {
    await api('POST', `/academic-years/${y2}/current`);
    const list = (await api('GET', '/students')).json();
    expect(list.year.label).toBe('2027-28');
    const byName = Object.fromEntries(
      list.data.map((s: { name: string; placement: { classLabel: string } | null }) => [
        s.name,
        s.placement?.classLabel,
      ]),
    );
    expect(byName).toEqual({ Aarav: 'Class 11 Science', Diya: 'Class 10' });
  });
});
