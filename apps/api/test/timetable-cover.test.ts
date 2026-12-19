import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Timetable slice 5: substitutes (timetable.md §13 (8)–(11)). */
let t: TestApp;
let admin: string;
let principal: string;
let office: string;
const tok = {} as Record<'Meena' | 'Ravi' | 'Asha', string>;
const uid = {} as Record<'Meena' | 'Ravi' | 'Asha', string>;
const staff = {} as Record<'Meena' | 'Ravi' | 'Asha' | 'Gopal', string>;
/** Meena's Monday lessons: P1 MATH 6-A, P2 ENG 6-B. Ravi's: P1 ENG 6-B. */
const lesson = {} as Record<'meenaP1' | 'meenaP2' | 'raviP1', string>;
let asha1: string;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const MON = (() => {
  let d = addDays(TODAY, 7);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();
const SUN = addDays(MON, -1);
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const names = (xs: Array<{ name: string }>) => xs.map((x) => x.name);
const told = (userId: string, type: string) => t.db.notification.count({ where: { userId, type } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable', 'leave', 'events'])
    await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.db.notification.deleteMany({ where: { type: { startsWith: 'timetable.cover' } } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;

  await ok(
    api('POST', '/academic-years', admin, {
      label: `${addDays(TODAY, -30).slice(0, 4)}-${String((Number(addDays(TODAY, -30).slice(0, 4)) + 1) % 100).padStart(2, '0')}`,
      startDate: addDays(TODAY, -30),
      endDate: addDays(TODAY, 300),
      makeCurrent: true,
    }),
    201,
  );
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const cls = (await ok(api('GET', '/academics/classes', admin))).data[0] as {
    id: string;
    sections: Array<{ id: string; name: string }>;
  };
  const sec = (n: string) => cls.sections.find((s) => s.name === n)!.id;
  const sub = {} as Record<'ENG' | 'MATH', string>;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
  ] as const)
    sub[code] = (await ok(api('POST', '/academics/subjects', admin, { code, name }), 201)).id;
  await api('PUT', `/academics/classes/${cls.id}/subjects`, admin, {
    subjects: [{ subjectId: sub.ENG }, { subjectId: sub.MATH }],
  });
  for (const first of ['Asha', 'Gopal', 'Meena', 'Ravi'] as const) {
    staff[first] = (
      await ok(
        api('POST', '/staff', admin, { firstName: first, gender: 'female', designation: 'TGT' }),
        201,
      )
    ).id;
    if (first === 'Gopal') continue;
    const u = await createUser(t.db, 'teacher');
    uid[first] = u.id;
    tok[first] = (await login(t.app, u.email)).token;
    await t.db.staff.update({ where: { id: staff[first] }, data: { userId: u.id } });
  }

  const bells = await ok(
    api('POST', '/timetable/bell-schedules', office, {
      name: 'Senior',
      plans: [
        {
          weekdays: [1, 2, 3, 4, 5],
          periods: [
            { name: 'P1', start: '08:00', end: '08:40' },
            { name: 'P2', start: '08:40', end: '09:20' },
          ],
        },
      ],
    }),
    201,
  );
  const [p1, p2] = bells.plans[0].periods.map((p: { id: string }) => p.id);
  const cell = async (section: string, periodId: string, subjectId: string, who: string) => {
    const g = await ok(
      api('PUT', `/timetable/sections/${section}/cells`, office, {
        weekday: 1,
        periodId,
        lessons: [{ subjectId, teacherId: who, sectionIds: [section] }],
      }),
    );
    return (g.lessons as Array<{ id: string; periodId: string; weekday: number }>).find(
      (l) => l.periodId === periodId && l.weekday === 1,
    )!.id;
  };
  lesson.meenaP1 = await cell(sec('A'), p1, sub.MATH, staff.Meena);
  lesson.meenaP2 = await cell(sec('B'), p2, sub.ENG, staff.Meena);
  lesson.raviP1 = await cell(sec('B'), p1, sub.ENG, staff.Ravi);
  await cell(sec('A'), p2, sub.MATH, staff.Asha);

  // Meena is on approved leave on Monday.
  const types = (await ok(api('POST', '/leave/types/starters', office))).data as Array<{
    id: string;
    name: string;
  }>;
  const lv = await ok(
    api('POST', '/leave/requests', tok.Meena, {
      typeId: types.find((x) => x.name === 'Casual leave')!.id,
      fromDate: MON,
      toDate: MON,
    }),
    201,
  );
  await ok(api('POST', `/leave/requests/${lv.id}/approve`, principal, {}));
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('timetable: substitutes (slice 5)', () => {
  it('the board lists teachers on approved leave with their periods; office and principal only', async () => {
    const b = await ok(api('GET', `/timetable/cover?date=${MON}`, office));
    expect(b.closed).toBeNull();
    expect(b.away).toHaveLength(1);
    expect(b.away[0]).toMatchObject({
      staff: { id: staff.Meena, name: 'Meena' },
      leave: { typeName: 'Casual leave', halfDay: null },
    });
    expect(
      b.away[0].periods.map(
        (p: { start: string; subjectName: string; sections: string[] }) =>
          `${p.start} ${p.subjectName} ${p.sections.join('+')}`,
      ),
    ).toEqual(['08:00 Mathematics Class 6-A', '08:40 English Class 6-B']);
    expect(b).toMatchObject({ covered: 0, open: 2 });
    await ok(api('GET', `/timetable/cover?date=${MON}`, principal));
    expect((await api('GET', `/timetable/cover?date=${MON}`, tok.Ravi)).statusCode).toBe(403);

    const sun = await ok(api('GET', `/timetable/cover?date=${SUN}`, office));
    expect(sun).toMatchObject({ closed: { kind: 'weekly' }, away: [] });
  });

  it('suggests free teachers only: who knows the class first, busy and away teachers left out', async () => {
    const p1 = await ok(
      api('GET', `/timetable/cover/free?date=${MON}&lessonId=${lesson.meenaP1}`, office),
    );
    // Ravi teaches in P1; Meena is away. Asha teaches 6-A.
    expect(names(p1.data)).toEqual(['Asha', 'Gopal']);
    expect(p1.data[0]).toMatchObject({ knowsClass: true, thisWeek: 0 });
    const p2 = await ok(
      api('GET', `/timetable/cover/free?date=${MON}&lessonId=${lesson.meenaP2}`, office),
    );
    expect(names(p2.data)).toEqual(['Ravi', 'Gopal']);
  });

  it('assigns a free teacher, who is told and sees it on Today’s classes; busy teachers are refused', async () => {
    const busy = await api('PUT', '/timetable/cover', office, {
      date: MON,
      lessonId: lesson.meenaP1,
      substituteId: staff.Ravi,
      reason: 'leave',
    });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().detail).toContain('Ravi');
    expect(
      (
        await api('PUT', '/timetable/cover', office, {
          date: MON,
          lessonId: lesson.meenaP1,
          substituteId: staff.Meena,
          reason: 'leave',
        })
      ).statusCode,
    ).toBe(400);

    const c = await ok(
      api('PUT', '/timetable/cover', office, {
        date: MON,
        lessonId: lesson.meenaP1,
        substituteId: staff.Asha,
        reason: 'leave',
        note: 'Revision worksheet on the desk',
      }),
    );
    asha1 = c.id;
    expect(c).toMatchObject({ substitute: { name: 'Asha' }, reason: 'leave' });
    expect(await told(uid.Asha, 'timetable.cover.assigned')).toBe(1);

    const today = await ok(api('GET', `/timetable/today?date=${MON}`, tok.Asha));
    expect(today.covering).toEqual([
      expect.objectContaining({ start: '08:00', subjectName: 'Mathematics', forName: 'Meena' }),
    ]);
    const mine = await ok(api('GET', '/timetable/cover/mine', tok.Asha));
    expect(mine.data).toEqual([expect.objectContaining({ date: MON, periodName: 'P1' })]);
    // On the substitute's own calendar too, and on nobody else's (issue #40).
    const calendar = async (token: string) =>
      (await ok(api('GET', `/events?from=${MON}&to=${MON}`, token))).events;
    expect(await calendar(tok.Asha)).toEqual([
      expect.objectContaining({ source: 'substitution', startDate: MON, startTime: '08:00' }),
    ]);
    expect(await calendar(tok.Ravi)).toEqual([]);
    expect(await calendar(office)).toEqual([]);
    expect((await ok(api('GET', '/timetable/cover/mine', tok.Ravi))).data).toEqual([]);
    const meena = await ok(api('GET', `/timetable/today?date=${MON}`, tok.Meena));
    expect(meena.coveredLessonIds).toEqual([lesson.meenaP1]);

    const b = await ok(api('GET', `/timetable/cover?date=${MON}`, office));
    expect(b).toMatchObject({ covered: 1, open: 1 });
    expect(b.away[0].periods[0].cover).toMatchObject({ substitute: { name: 'Asha' } });

    expect(
      (
        await api('PUT', '/timetable/cover', office, {
          date: SUN,
          lessonId: lesson.meenaP1,
          substituteId: staff.Gopal,
          reason: 'leave',
        })
      ).statusCode,
    ).toBe(400);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'timetable.cover.assign', entityId: asha1 },
    });
    expect(audit).not.toBeNull();
  });

  it('covers any absence: a teacher at training is added by hand and then stays away all day', async () => {
    expect(
      (await api('POST', '/timetable/cover/away', tok.Ravi, { date: MON, staffId: staff.Ravi }))
        .statusCode,
    ).toBe(403);
    await ok(api('POST', '/timetable/cover/away', office, { date: MON, staffId: staff.Ravi }));
    // Away from that moment, before any of their periods is covered (issue #40).
    const before = await ok(
      api('GET', `/timetable/cover/free?date=${MON}&lessonId=${lesson.meenaP2}`, office),
    );
    expect(names(before.data)).toEqual(['Gopal']);
    expect(
      (
        await api('PUT', '/timetable/cover', office, {
          date: MON,
          lessonId: lesson.meenaP2,
          substituteId: staff.Ravi,
          reason: 'leave',
        })
      ).statusCode,
    ).toBe(409);
    const b = await ok(api('GET', `/timetable/cover?date=${MON}`, office));
    const ravi = b.away.find((a: { staff: { id: string } }) => a.staff.id === staff.Ravi);
    expect(ravi).toMatchObject({ leave: null, marked: true });
    expect(ravi.periods.map((p: { lessonId: string }) => p.lessonId)).toEqual([lesson.raviP1]);
    await ok(
      api('PUT', '/timetable/cover', office, {
        date: MON,
        lessonId: lesson.raviP1,
        substituteId: staff.Gopal,
        reason: 'training',
      }),
    );
    // Ravi is now away (covered), so he isn't offered for Meena's P2; Gopal is busy only in P1.
    const p2 = await ok(
      api('GET', `/timetable/cover/free?date=${MON}&lessonId=${lesson.meenaP2}`, office),
    );
    expect(names(p2.data)).toEqual(['Gopal']);
    // Taken off the away list, Ravi stays on the board because a period of theirs is covered.
    await ok(api('DELETE', `/timetable/cover/away/${MON}/${staff.Ravi}`, office));
    const again = await ok(api('GET', `/timetable/cover?date=${MON}`, office));
    expect(names(again.away.map((a: { staff: { name: string } }) => a.staff))).toEqual([
      'Meena',
      'Ravi',
    ]);
  });

  it('a substitute marked away loses those periods that day and is told', async () => {
    const day = addDays(MON, 7);
    const put = (substituteId: string) =>
      api('PUT', '/timetable/cover', office, {
        date: day,
        lessonId: lesson.meenaP1,
        substituteId,
        reason: 'training',
      });
    await ok(put(staff.Asha));
    const removed = await told(uid.Asha, 'timetable.cover.removed');
    const r = await ok(
      api('POST', '/timetable/cover/away', office, { date: day, staffId: staff.Asha }),
    );
    expect(r.freed).toBe(1);
    expect(await told(uid.Asha, 'timetable.cover.removed')).toBe(removed + 1);
    expect((await put(staff.Asha)).statusCode).toBe(409);
    expect(await t.db.ttCover.count({ where: { date: new Date(`${day}T00:00:00Z`) } })).toBe(0);
  });

  it('changing or removing a substitute tells them; the month report counts per teacher', async () => {
    await ok(
      api('PUT', '/timetable/cover', office, {
        date: MON,
        lessonId: lesson.meenaP2,
        substituteId: staff.Gopal,
        reason: 'leave',
      }),
    );
    const before = await told(uid.Asha, 'timetable.cover.removed');
    await ok(api('DELETE', `/timetable/cover/${asha1}`, office));
    expect(await told(uid.Asha, 'timetable.cover.removed')).toBe(before + 1);
    expect((await api('DELETE', `/timetable/cover/${asha1}`, office)).statusCode).toBe(404);

    const r = await ok(api('GET', `/timetable/cover/report?month=${MON.slice(0, 7)}`, principal));
    expect(r.total).toBe(2);
    const row = (n: string) =>
      r.data.find((x: { staff: { name: string } }) => x.staff.name === n) ?? null;
    expect(row('Gopal')).toMatchObject({ taken: 2, coveredFor: 0 });
    expect(row('Meena')).toMatchObject({ taken: 0, coveredFor: 1 });
    expect(row('Ravi')).toMatchObject({ taken: 0, coveredFor: 1 });
    expect(row('Asha')).toBeNull();
    expect(
      (await api('GET', `/timetable/cover/report?month=${MON.slice(0, 7)}`, tok.Asha)).statusCode,
    ).toBe(403);
  });
});
