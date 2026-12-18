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
import { tenant } from '../src/platform/tenant.js';
import { smsOutbox } from '../src/modules/core-auth/index.js';

/** Library books slices 3–4 (library-books.md §13 (2)–(3)): late fines and lost books as fee dues. */
let t: TestApp;
let admin: string;
let librarian: string;
let principal: string;
let asha: string;
let ravi: string;
const acc: number[] = [];

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const issue = async (borrower: object, accessionNo: number, lateBy = 0) => {
  const l = await ok(
    api('POST', '/library-books/loans', librarian, { borrower, accessionNo }),
    201,
  );
  if (lateBy)
    await t.db.libraryLoan.update({
      where: { id: l.id },
      data: {
        issuedOn: new Date(`${addDays(TODAY, -lateBy - 14)}T00:00:00Z`),
        dueOn: new Date(`${addDays(TODAY, -lateBy)}T00:00:00Z`),
      },
    });
  return l.id as string;
};
const dues = (studentId: string) =>
  t.db.feeDue.findMany({ where: { studentId }, orderBy: { raisedAt: 'asc' } });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'fees', 'library-books', 'data-tools'])
    await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  librarian = (await login(t.app, (await createUser(t.db, 'librarian')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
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
      classes: [{ name: '6', sections: ['A'] }],
    }),
  );
  const sec = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0].sections[0]
    .id;
  asha = (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName: 'Asha', lastName: 'Rath', gender: 'female', dob: '2014-01-02' },
        guardians: [
          { name: 'Asha Mother', relation: 'mother', phone: '9833300001', isPrimary: true },
        ],
        enrollment: { sectionId: sec },
      }),
      201,
    )
  ).id;
  ravi = (
    await ok(
      api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'TGT' }),
      201,
    )
  ).id;
  const priced = await ok(
    api('POST', '/library-books/titles', librarian, {
      title: 'Malgudi Days',
      copies: { count: 4, pricePaise: 1_500 },
    }),
    201,
  );
  const unpriced = await ok(
    api('POST', '/library-books/titles', librarian, { title: 'Old Atlas', copies: { count: 2 } }),
    201,
  );
  acc.push(...priced.copyList.map((c: { accessionNo: number }) => c.accessionNo));
  acc.push(...unpriced.copyList.map((c: { accessionNo: number }) => c.accessionNo));
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('library books — late fines (slice 3)', () => {
  it('shows the fine while out and charges it on return, capped at the price', async () => {
    const id = await issue({ kind: 'student', id: asha }, acc[0]!, 6);
    const b = await ok(api('GET', `/library-books/borrowers/student/${asha}`, librarian));
    expect(b.loans[0]).toMatchObject({ daysLate: 6, finePaise: 600 });
    const back = await ok(api('POST', `/library-books/loans/${id}/return`, librarian, {}));
    expect(back).toMatchObject({
      outcome: 'returned',
      finePaise: 600,
      fineCharged: true,
      fineWaivedReason: null,
    });
    const [d] = await dues(asha);
    expect(d).toMatchObject({
      kind: 'charge',
      name: 'Library late fine',
      totalPaise: 600,
      classLabel: 'Class 6 A',
    });

    // 30 days late at ₹1 = ₹30, but the copy costs ₹15.
    const capped = await issue({ kind: 'student', id: asha }, acc[1]!, 30);
    expect(
      (await ok(api('POST', `/library-books/loans/${capped}/return`, librarian, {}))).finePaise,
    ).toBe(1_500);
  });

  it('the librarian waives a fine with a reason; staff are never fined', async () => {
    const before = (await dues(asha)).length;
    const id = await issue({ kind: 'student', id: asha }, acc[2]!, 2);
    await ok(api('POST', `/library-books/loans/${id}/return`, librarian, { waiveFine: 'x' }), 400);
    const w = await ok(
      api('POST', `/library-books/loans/${id}/return`, librarian, { waiveFine: 'Was in hospital' }),
    );
    expect(w).toMatchObject({
      finePaise: 200,
      fineCharged: false,
      fineWaivedReason: 'Was in hospital',
    });
    expect(await dues(asha)).toHaveLength(before);

    const s = await issue({ kind: 'staff', id: ravi }, acc[3]!, 9);
    expect(await ok(api('POST', `/library-books/loans/${s}/return`, librarian, {}))).toMatchObject({
      daysLate: 9,
      finePaise: 0,
      fineCharged: false,
    });
  });
});

describe('library books — lost and damaged copies (slice 4)', () => {
  it('a lost copy is charged at its price and leaves the stock; found again it comes back', async () => {
    const id = await issue({ kind: 'student', id: asha }, acc[0]!);
    const l = await ok(api('POST', `/library-books/loans/${id}/lost`, librarian, { kind: 'lost' }));
    expect(l).toMatchObject({ outcome: 'lost', chargePaise: 1_500, chargeCharged: true });
    expect((await dues(asha)).at(-1)).toMatchObject({
      name: 'Library book lost',
      totalPaise: 1_500,
    });
    const look = await ok(api('GET', `/library-books/copies/by-accession/${acc[0]}`, librarian));
    expect(look.copy.status).toBe('lost');
    const back = await ok(
      api('POST', `/library-books/copies/${look.copy.id}/reinstate`, librarian),
    );
    expect(back.copyList.find((c: { id: string }) => c.id === look.copy.id).status).toBe(
      'available',
    );
  });

  it('a copy with no price needs the school amount; only the principal waives', async () => {
    const id = await issue({ kind: 'student', id: asha }, acc[4]!);
    expect(
      (
        await ok(
          api('POST', `/library-books/loans/${id}/lost`, librarian, { kind: 'damaged' }),
          409,
        )
      ).reason,
    ).toBe('no_price');
    await ok(
      api('POST', `/library-books/loans/${id}/lost`, librarian, {
        kind: 'damaged',
        waiveCharge: 'Old copy anyway',
      }),
      403,
    );
    const w = await ok(
      api('POST', `/library-books/loans/${id}/lost`, principal, {
        kind: 'damaged',
        waiveCharge: 'Old copy anyway',
      }),
      409, // still needs an amount to record
    );
    expect(w.reason).toBe('no_price');
    const settings = await ok(api('GET', '/library-books/settings', principal));
    const { canManage: _c, ...rules } = settings;
    await ok(
      api('PUT', '/library-books/settings', principal, { ...rules, lostAmountPaise: 25_000 }),
    );
    const before = (await dues(asha)).length;
    const d = await ok(
      api('POST', `/library-books/loans/${id}/lost`, principal, {
        kind: 'damaged',
        waiveCharge: 'Old copy anyway',
      }),
    );
    expect(d).toMatchObject({
      outcome: 'damaged',
      chargePaise: 25_000,
      chargeCharged: false,
      chargeWaivedReason: 'Old copy anyway',
    });
    expect(await dues(asha)).toHaveLength(before);
    const look = await ok(api('GET', `/library-books/copies/by-accession/${acc[4]}`, librarian));
    expect(look.copy).toMatchObject({
      status: 'withdrawn',
      withdrawnReason: 'Returned damaged beyond use',
    });
  });
});

describe('library books — parents, reminders and old stock (slice 5)', () => {
  it('a parent sees their child’s books out with the fine so far, and gets overdue reminders', async () => {
    const res = await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName: 'Neel', lastName: 'Das', gender: 'male', dob: '2014-03-03' },
        guardians: [
          { name: 'Neel Father', relation: 'father', phone: '9833300077', isPrimary: true },
        ],
        enrollment: {
          sectionId: (await t.db.section.findFirstOrThrow({ select: { id: true } })).id,
        },
      }),
      201,
    );
    const neel = res.id as string;
    await ok(api('POST', `/students/guardians/${res.guardians[0].id}/access`, admin));
    await t.db.otpChallenge.deleteMany();
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: '9833300077' });
    const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
    const parent = (
      await ok(api('POST', '/auth/otp/verify', undefined, { phone: '9833300077', code }))
    ).accessToken as string;

    const late = await issue({ kind: 'student', id: neel }, acc[3]!, 8);
    const card = await ok(api('GET', `/library-books/children/${neel}`, parent));
    expect(card.out).toEqual([
      expect.objectContaining({
        id: late,
        title: 'Malgudi Days',
        daysLate: 8,
        finePaise: 800,
        returnedOn: null,
      }),
    ]);
    await ok(api('GET', `/library-books/children/${asha}`, parent), 404);
    await ok(api('GET', '/library-books/loans', parent), 403);

    // 8 days late = the second weekly reminder day (1, 8, 15 …); once a day only.
    await t.db.notification.deleteMany();
    const run = () => tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('library-books.overdue'));
    await run();
    await run();
    const sent = await t.db.notification.findMany({ where: { type: 'library-books.overdue' } });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.title).toBe('Library book overdue: Malgudi Days (Neel)');

    await ok(api('POST', `/library-books/loans/${late}/return`, librarian, {}));
    const after = await ok(api('GET', `/library-books/children/${neel}`, parent));
    expect(after).toMatchObject({
      out: [],
      recent: [{ id: late, finePaise: 800, outcome: 'returned' }],
    });
  });

  it('brings an old register in through Data tools, one row per copy', async () => {
    const head = 'Accession No,Title,Author,ISBN,Price,Shelf';
    const lines = [
      '5001,Panchatantra,Vishnu Sharma,,120,Rack 1',
      '5002,Panchatantra,Vishnu Sharma,,120,Rack 1',
      ',Malgudi Days,,,,', // a copy of a book already there, next free number
      `${acc[0]},Clash,,,,`, // accession no. taken: skipped
      '5003,,,,,', // no title
      '5004,Bad ISBN,,12345,,',
    ];
    const up = await ok(
      api('POST', '/data/imports', librarian, {
        entity: 'library_books',
        fileName: 'register.csv',
        file: Buffer.from([head, ...lines].join('\n')).toString('base64'),
        onDuplicate: 'skip',
      }),
      201,
    );
    expect(up.summary).toMatchObject({ create: 3, skip: 1, error: 2 });
    const done = await ok(
      api('POST', `/data/imports/${up.id}/commit`, librarian, { idempotencyKey: 'lib-import-1' }),
    );
    expect(done.status).toBe('committed');
    const panch = await t.db.libraryBookTitle.findMany({
      where: { title: 'Panchatantra' },
      include: { copies: true },
    });
    expect(panch).toHaveLength(1);
    expect(panch[0]!.copies.map((c) => [c.accessionNo, c.pricePaise, c.shelf]).sort()).toEqual([
      [5001, 12_000, 'Rack 1'],
      [5002, 12_000, 'Rack 1'],
    ]);
    const malgudi = await t.db.libraryBookCopy.findFirstOrThrow({ where: { accessionNo: 5003 } });
    expect(
      (await t.db.libraryBookTitle.findUniqueOrThrow({ where: { id: malgudi.titleId } })).title,
    ).toBe('Malgudi Days');
  });
});
