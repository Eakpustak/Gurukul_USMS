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

/** Correction requests: teachers/office ask, office/principal decide, approval applies the change. */
let t: TestApp;
let office: string;
let principal: string;
let teacher: string;
let accountant: string;
const ids: Record<string, string> = {};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'core.files'])
    await setModule(t, m, true).catch(() => {});
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  const admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tUser.email)).token;

  await api('POST', '/academic-years', admin, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '8', sections: ['A', 'B'] }],
  });
  const c8 = (await api('GET', '/academics/classes', admin)).json().data[0];
  const [secA, secB] = [c8.sections[0].id, c8.sections[1].id];

  // Aarav and Diya are siblings (same father); Chirag is in 8-B.
  const aarav = (
    await api('POST', '/students', office, {
      student: { firstName: 'Aarav', lastName: 'Sharma', gender: 'male', dob: '2014-06-10' },
      guardians: [{ name: 'Rohit Sharma', phone: '9876543210', relation: 'father' }],
      enrollment: { sectionId: secA },
    })
  ).json();
  ids.aarav = aarav.id;
  ids.rohit = aarav.guardians[0].id;
  ids.diya = (
    await api('POST', '/students', office, {
      student: { firstName: 'Diya', lastName: 'Sharma', gender: 'female', dob: '2016-02-01' },
      guardians: [{ guardianId: ids.rohit, relation: 'father' }],
      enrollment: { sectionId: secA },
    })
  ).json().id;
  ids.chirag = (
    await api('POST', '/students', office, {
      student: { firstName: 'Chirag', gender: 'male', dob: '2014-01-01' },
      guardians: [{ name: 'Parent Chirag', phone: '9000022222', relation: 'mother' }],
      enrollment: { sectionId: secB },
    })
  ).json().id;
  ids.birthCert = (
    await api('POST', `/students/${ids.aarav}/documents`, office, {
      type: 'birth_certificate',
      fileName: 'birth.pdf',
      file: PDF.toString('base64'),
    })
  ).json().documents[0].id;

  // The teacher is class teacher of 8-A.
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Meena', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });
});
afterAll(() => t.close());

describe('correction requests', () => {
  it('a teacher asks to fix a date of birth; nothing changes yet', async () => {
    const res = await api('POST', `/students/${ids.aarav}/corrections`, teacher, {
      changes: [{ target: 'student', field: 'dob', to: '2014-03-12' }],
      reason: 'Birth certificate shows 12 Mar 2014',
    });
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    ids.dobRequest = c.id;
    expect(c).toMatchObject({
      status: 'pending',
      student: { name: 'Aarav Sharma', placement: 'Class 8-A' },
      changes: [
        {
          whose: 'Student',
          label: 'Date of birth',
          from: '2014-06-10',
          to: '2014-03-12',
          current: '2014-06-10',
        },
      ],
      canWithdraw: true,
      canDecide: false,
    });
    expect((await api('GET', `/students/${ids.aarav}`, office)).json().dob).toBe('2014-06-10');
  });

  it("teachers can't ask about students outside their classes, or decide", async () => {
    const res = await api('POST', `/students/${ids.chirag}/corrections`, teacher, {
      changes: [{ target: 'student', field: 'firstName', to: 'Chiraag' }],
      reason: 'Spelling on the TC',
    });
    expect(res.statusCode).toBe(404);
    const decide = await api('POST', `/students/corrections/${ids.dobRequest}/decision`, teacher, {
      decision: 'approve',
    });
    expect(decide.statusCode).toBe(403);
    expect((await api('GET', '/students/corrections', accountant)).statusCode).toBe(403);
  });

  it('checks values with the same rules as an edit, and one open request per field', async () => {
    const full = await api('POST', `/students/${ids.aarav}/corrections`, office, {
      changes: [{ target: 'student', field: 'aadhaarLast4', to: '1234 5678 9012' }],
      reason: 'Parent gave Aadhaar',
    });
    expect(full.statusCode).toBe(400);
    expect(full.json().detail).toBe(
      "Aadhaar (last 4): Don't enter the full Aadhaar — only its last 4 digits",
    );
    const same = await api('POST', `/students/${ids.aarav}/corrections`, office, {
      changes: [{ target: 'student', field: 'firstName', to: 'Aarav' }],
      reason: 'No change really',
    });
    expect(same.json().detail).toBe('First name is already that.');
    const twice = await api('POST', `/students/${ids.aarav}/corrections`, office, {
      changes: [{ target: 'student', field: 'dob', to: '2014-03-13' }],
      reason: 'Another date',
    });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().detail).toBe(
      'A request to change Date of birth is already waiting for review.',
    );
  });

  it("the office logs a parent's request with proof; the mobile is saved like an edit would", async () => {
    const res = await api('POST', `/students/${ids.aarav}/corrections`, office, {
      changes: [
        { target: 'guardian', guardianId: ids.rohit, field: 'phone', to: '+91 98111 22233' },
      ],
      reason: 'Father changed his number',
      requestedByGuardianId: ids.rohit,
      evidenceDocumentId: ids.birthCert,
    });
    expect(res.statusCode, res.body).toBe(201);
    ids.phoneRequest = res.json().id;
    expect(res.json()).toMatchObject({
      onBehalfOf: { name: 'Rohit Sharma', relation: 'Father' },
      changes: [
        { whose: 'Rohit Sharma (Father)', label: 'Mobile', from: '9876543210', to: '9811122233' },
      ],
    });
    expect(res.json().evidence.url).toMatch(/^\/api\/v1\/files\//);
  });

  it('reviewers see the queue; requesters see their own', async () => {
    const queue = (await api('GET', '/students/corrections', principal)).json();
    expect(queue.pendingCount).toBe(2);
    expect(queue.data.every((c: { canDecide: boolean }) => c.canDecide)).toBe(true);
    const mine = (await api('GET', '/students/corrections', teacher)).json();
    expect(mine.data.map((c: { id: string }) => c.id)).toEqual([ids.dobRequest]);
    expect(mine.data[0].evidence).toBeNull();
  });

  it('approval applies the change through the normal edit (siblings share the guardian)', async () => {
    const res = await api('POST', `/students/corrections/${ids.phoneRequest}/decision`, principal, {
      decision: 'approve',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'approved',
      decidedBy: { name: expect.any(String) },
    });
    const diya = (await api('GET', `/students/${ids.diya}`, office)).json();
    expect(diya.guardians[0].phone).toBe('9811122233');
    const again = await api(
      'POST',
      `/students/corrections/${ids.phoneRequest}/decision`,
      principal,
      {
        decision: 'reject',
        note: 'oops',
      },
    );
    expect(again.statusCode).toBe(409);
  });

  it("won't approve a change to a field someone edited since", async () => {
    await api('PATCH', `/students/${ids.aarav}`, office, { dob: '2014-06-11' });
    const res = await api('POST', `/students/corrections/${ids.dobRequest}/decision`, office, {
      decision: 'approve',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain('Date of birth was changed after this request was made');
    expect((await api('GET', `/students/${ids.aarav}`, office)).json().dob).toBe('2014-06-11');
  });

  it('rejecting needs a reason; withdrawing is for the requester', async () => {
    const noNote = await api('POST', `/students/corrections/${ids.dobRequest}/decision`, office, {
      decision: 'reject',
    });
    expect(noNote.statusCode).toBe(400);
    const rej = await api('POST', `/students/corrections/${ids.dobRequest}/decision`, office, {
      decision: 'reject',
      note: 'Already corrected by the office',
    });
    expect(rej.json()).toMatchObject({
      status: 'rejected',
      decisionNote: 'Already corrected by the office',
    });

    const c = (
      await api('POST', `/students/${ids.diya}/corrections`, teacher, {
        changes: [{ target: 'student', field: 'middleName', to: 'Rani' }],
        reason: 'Mother says she has a middle name',
      })
    ).json();
    const w = await api('POST', `/students/corrections/${c.id}/withdraw`, teacher);
    expect(w.json().status).toBe('withdrawn');
  });

  it('audit records who asked and decided, with field names only', async () => {
    const rows = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'students.correction.' } },
    });
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set([
        'students.correction.create',
        'students.correction.approve',
        'students.correction.reject',
        'students.correction.withdraw',
      ]),
    );
    const text = JSON.stringify(rows.map((r) => [r.before, r.after]));
    for (const v of ['2014-03-12', '9811122233', 'Rani']) expect(text).not.toContain(v);
    // The approved change itself went through the normal edit audit.
    expect(
      await t.db.auditLog.count({
        where: { action: 'students.guardian.update', entityId: ids.aarav },
      }),
    ).toBe(1);
  });

  it("a student's page lists its requests for whoever can see the student", async () => {
    const res = (await api('GET', `/students/${ids.aarav}/corrections`, teacher)).json();
    expect(res.data.map((c: { status: string }) => c.status).sort()).toEqual([
      'approved',
      'rejected',
    ]);
    expect((await api('GET', `/students/${ids.chirag}/corrections`, teacher)).statusCode).toBe(404);
  });
});
