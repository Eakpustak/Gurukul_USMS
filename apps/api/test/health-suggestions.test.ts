import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Health slice 2 (health.md §13 (2), (5)–(8)): parents' card and suggested changes. */
let t: TestApp;
let admin: string;
let nurse: string;
let principal: string;
let office: string;
let mother: string;
let motherId: string;
let father: string;
let stranger: string;
let asha: string;
let farah: string;
let nurseId: string;

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const FLAG = 'health.parent_view';

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const setFlag = async (enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const notes = (userId: string, type: string) =>
  t.db.notification.findMany({ where: { userId, type } });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'health']) await setModule(t, m, true);
  await allowParentPasswords(t);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const n = await createUser(t.db, 'school_nurse');
  nurseId = n.id;
  nurse = (await login(t.app, n.email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const m = await createUser(t.db, 'parent');
  const f = await createUser(t.db, 'parent');
  const s = await createUser(t.db, 'parent');
  motherId = m.id;
  mother = (await login(t.app, m.email)).token;
  father = (await login(t.app, f.email)).token;
  stranger = (await login(t.app, s.email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: year,
      classes: [{ name: '4', sections: ['A'] }],
    }),
  );
  const secA = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0]
    .sections[0].id;
  const admit = async (firstName: string, guardians: object[]) =>
    ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
        guardians,
        enrollment: { sectionId: secA },
      }),
      201,
    );
  const a = await admit('Asha', [
    { name: 'Asha Mother', relation: 'mother', phone: '9811100001', isPrimary: true },
    { name: 'Asha Father', relation: 'father', phone: '9811100002' },
  ]);
  asha = a.id;
  farah = (
    await admit('Farah', [
      { name: 'Farah Mother', relation: 'mother', phone: '9811100003', isPrimary: true },
    ])
  ).id;
  // Link the parents' logins to Asha's guardians.
  for (const [i, uid] of [motherId, f.id].entries())
    await t.db.guardian.update({ where: { id: a.guardians[i].id }, data: { userId: uid } });

  await ok(
    api('PUT', `/health/students/${asha}`, nurse, {
      alert: 'Peanut allergy',
      allergies: 'Peanuts',
      medicines: 'Inhaler',
      notes: 'Private to the nurse',
    }),
  );
});
afterAll(async () => {
  await setFlag(false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('health — parents suggest changes (slice 2)', () => {
  let first: string;

  it('parents see nothing while the school hasn’t switched parents’ view on', async () => {
    await ok(api('GET', `/health/children/${asha}`, mother), 403);
    await setFlag(true);
  });

  it('parents see their own child’s record without the nurse’s notes', async () => {
    const r = await ok(api('GET', `/health/children/${asha}`, mother));
    expect(r).toMatchObject({
      student: { id: asha, firstName: 'Asha' },
      profile: { alert: 'Peanut allergy', allergies: 'Peanuts', medicines: 'Inhaler' },
      suggestion: null,
    });
    expect(r.profile).not.toHaveProperty('notes');
    expect(JSON.stringify(r)).not.toContain('Private');
    await ok(api('GET', `/health/children/${farah}`, mother), 404);
    await ok(api('GET', `/health/children/${asha}`, stranger), 404);
    await ok(api('GET', `/health/children/${farah}`, father), 404);
    await ok(api('GET', `/health/children/${asha}`, office), 403);
  });

  it('a parent suggests changes: only the changed fields are kept, sealed; reviewers told', async () => {
    const r = await ok(
      api('POST', `/health/children/${asha}/suggestions`, mother, {
        alert: 'Peanut allergy',
        allergies: 'Peanuts, cashews',
        medicines: null,
        diet: 'No nuts',
        note: 'Allergy test last month',
      }),
      201,
    );
    expect(r.suggestion).toMatchObject({ status: 'pending', mine: true });
    expect(r.suggestion.fields.sort()).toEqual(['allergies', 'diet', 'medicines']);
    first = r.suggestion.id;

    const row = await t.db.healthSuggestion.findUnique({ where: { id: first } });
    expect(row?.sealed).toMatch(/^v1\./);
    expect(row?.sealed).not.toContain('cashews');
    expect(await notes(nurseId, 'health.suggestion.asked')).toHaveLength(1);
    const [a] = await audits('health.suggestion.create');
    expect(JSON.stringify(a)).not.toContain('cashews');

    // The other guardian sees it waiting, can't withdraw it, and can't send another.
    const other = await ok(api('GET', `/health/children/${asha}`, father));
    expect(other.suggestion).toMatchObject({ id: first, status: 'pending', mine: false });
    await ok(api('POST', `/health/children/${asha}/suggestions/${first}/withdraw`, father), 404);
    const dup = await api('POST', `/health/children/${asha}/suggestions`, father, {
      diet: 'Vegetarian',
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().reason).toBe('pending');
  });

  it('the nurse reviews now vs suggested (logged) and accepts: only those fields change', async () => {
    const list = await ok(api('GET', '/health/suggestions', nurse));
    expect(list.pending).toHaveLength(1);
    expect(list.pending[0]).toMatchObject({ id: first, student: { name: 'Asha Test' } });
    expect(JSON.stringify(list)).not.toContain('cashews'); // the list has no content

    const views = (await audits('health.profile.view')).length;
    const d = await ok(api('GET', `/health/suggestions/${first}`, nurse));
    expect(d.note).toBe('Allergy test last month');
    expect(d.canAccept).toBe(true);
    expect(d.changes).toContainEqual({
      field: 'allergies',
      now: 'Peanuts',
      suggested: 'Peanuts, cashews',
    });
    expect(d.changes).toContainEqual({ field: 'medicines', now: 'Inhaler', suggested: null });
    expect(await audits('health.profile.view')).toHaveLength(views + 1);

    // The nurse edits something else meanwhile; accepting must not undo it.
    await ok(
      api('PUT', `/health/students/${asha}`, nurse, {
        alert: 'Severe peanut allergy',
        allergies: 'Peanuts',
        medicines: 'Inhaler',
        notes: 'Private to the nurse',
      }),
    );
    const panel = await ok(api('GET', `/health/students/${asha}`, nurse));
    expect(panel.pendingSuggestionId).toBe(first);

    const after = await ok(api('POST', `/health/suggestions/${first}/accept`, nurse));
    expect(after.pending).toHaveLength(0);
    expect(after.decided[0]).toMatchObject({ id: first, status: 'accepted' });
    const p = (await ok(api('GET', `/health/students/${asha}`, principal))).profile;
    expect(p).toMatchObject({
      alert: 'Severe peanut allergy',
      allergies: 'Peanuts, cashews',
      medicines: null,
      diet: 'No nuts',
      notes: 'Private to the nurse',
    });
    expect(await notes(motherId, 'health.suggestion.accepted')).toHaveLength(1);
    await ok(api('POST', `/health/suggestions/${first}/accept`, nurse), 409);
    const save = (await audits('health.profile.save')).at(-1);
    expect(save?.after).toMatchObject({ suggestionId: first });
  });

  it('a suggestion with no change is refused; the sender can withdraw a waiting one', async () => {
    const same = await api('POST', `/health/children/${asha}/suggestions`, mother, {
      alert: 'Severe peanut allergy',
      allergies: 'Peanuts, cashews',
      diet: 'No nuts',
    });
    expect(same.statusCode).toBe(409);
    expect(same.json().reason).toBe('unchanged');

    const r = await ok(
      api('POST', `/health/children/${asha}/suggestions`, mother, {
        alert: 'Severe peanut allergy',
        allergies: 'Peanuts, cashews',
        diet: 'No nuts',
        doctorName: 'Dr. Rao',
      }),
      201,
    );
    const w = await ok(
      api('POST', `/health/children/${asha}/suggestions/${r.suggestion.id}/withdraw`, mother),
    );
    expect(w.suggestion).toMatchObject({ status: 'withdrawn' });
  });

  it('declining needs a reason the parents see; parents and office can’t review', async () => {
    const r = await ok(
      api('POST', `/health/children/${asha}/suggestions`, father, {
        alert: null,
        allergies: 'Peanuts, cashews',
        diet: 'No nuts',
      }),
      201,
    );
    const id = r.suggestion.id;
    await ok(api('GET', '/health/suggestions', mother), 403);
    await ok(api('GET', `/health/suggestions/${id}`, office), 403);
    expect(
      (await api('POST', `/health/suggestions/${id}/decline`, nurse, { reason: 'x' })).statusCode,
    ).toBe(400);
    await ok(
      api('POST', `/health/suggestions/${id}/decline`, principal, {
        reason: 'Please send the doctor’s letter first',
      }),
    );
    const seen = await ok(api('GET', `/health/children/${asha}`, father));
    expect(seen.suggestion).toMatchObject({
      status: 'declined',
      declineReason: 'Please send the doctor’s letter first',
    });
    expect(seen.profile.alert).toBe('Severe peanut allergy');
    const told = await notes(motherId, 'health.suggestion.declined');
    expect(told[0]?.body).toBe('Please send the doctor’s letter first');
  });
});
