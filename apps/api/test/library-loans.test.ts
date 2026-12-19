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

/** Library books slice 2 (library-books.md): loan rules, issue desk, returns, renewals. */
let t: TestApp;
let admin: string;
let librarian: string;
let principal: string;
let office: string;
let teacher: string;
let asha: string;
let bilal: string;
let gone: string;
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
const student = (id: string) => ({ kind: 'student', id });
const issue = (who: object, accessionNo: number, token = librarian) =>
  api('POST', '/library-books/loans', token, { borrower: who, accessionNo });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'library-books']) await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  librarian = (await login(t.app, (await createUser(t.db, 'librarian')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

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
  // Days 14–17 from today are holidays: a 14-day loan falls due after them.
  await ok(
    api('POST', `/academic-years/${year}/holidays`, admin, {
      title: 'Autumn break',
      startDate: addDays(TODAY, 14),
      endDate: addDays(TODAY, 17),
      type: 'vacation',
    }),
    201,
  );
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: year,
      classes: [{ name: '7', sections: ['B'] }],
    }),
  );
  const sec = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0].sections[0]
    .id;
  const admit = async (firstName: string, phone: string) =>
    (
      await ok(
        api('POST', '/students', admin, {
          admittedOn: addDays(TODAY, -60),
          student: { firstName, lastName: 'Kumari', gender: 'female', dob: '2013-04-02' },
          guardians: [{ name: `${firstName} Mother`, relation: 'mother', phone, isPrimary: true }],
          enrollment: { sectionId: sec },
        }),
        201,
      )
    ).id as string;
  asha = await admit('Asha', '9822200001');
  bilal = await admit('Bilal', '9822200002');
  gone = await admit('Gita', '9822200003');
  await t.db.student.update({ where: { id: gone }, data: { status: 'left' } });
  ravi = (
    await ok(
      api('POST', '/staff', admin, {
        firstName: 'Ravi',
        lastName: 'Nayak',
        gender: 'male',
        designation: 'TGT',
      }),
      201,
    )
  ).id;
  const b = await ok(
    api('POST', '/library-books/titles', librarian, {
      title: 'Malgudi Days',
      authors: 'R. K. Narayan',
      copies: { count: 5 },
    }),
    201,
  );
  acc.push(...b.copyList.map((c: { accessionNo: number }) => c.accessionNo));
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('library books — issue desk (slice 2)', () => {
  let first: string;

  it('default rules until the principal changes them; only the principal may', async () => {
    expect(await ok(api('GET', '/library-books/settings', librarian))).toMatchObject({
      studentBooks: 2,
      studentDays: 14,
      staffBooks: 5,
      staffDays: 30,
      maxRenewals: 1,
      canManage: false,
    });
    const body = {
      studentBooks: 2,
      studentDays: 14,
      staffBooks: 3,
      staffDays: 30,
      maxRenewals: 1,
      finePerDayPaise: 100,
      fineCapPaise: null,
      lostAmountPaise: null,
    };
    await ok(api('PUT', '/library-books/settings', librarian, body), 403);
    expect((await ok(api('PUT', '/library-books/settings', principal, body))).staffBooks).toBe(3);
  });

  it('finds students and staff together', async () => {
    const r = await ok(api('GET', '/library-books/borrowers?q=nayak', librarian));
    expect(r.data).toEqual([
      expect.objectContaining({ kind: 'staff', id: ravi, name: 'Ravi Nayak' }),
    ]);
    const s = await ok(api('GET', '/library-books/borrowers?q=asha', office));
    expect(s.data[0]).toMatchObject({ kind: 'student', id: asha, detail: 'Class 7 B' });
    await ok(api('GET', '/library-books/borrowers?q=asha', teacher), 403);
  });

  it('issues by accession number; the due date skips holidays', async () => {
    const l = await ok(issue(student(asha), acc[0]!), 201);
    first = l.id;
    expect(l).toMatchObject({
      copy: { accessionNo: acc[0] },
      book: { title: 'Malgudi Days' },
      borrower: { kind: 'student', id: asha, name: 'Asha Kumari' },
      issuedOn: TODAY,
      returnedOn: null,
      daysLate: 0,
      canRenew: true,
    });
    expect(l.dueOn > addDays(TODAY, 17)).toBe(true);
    expect(l.dueOn <= addDays(TODAY, 21)).toBe(true);
    // The copy now shows who has it, to those who may see loans only.
    const forLib = await ok(api('GET', `/library-books/titles/${l.book.id}`, librarian));
    expect(forLib.copyList[0]).toMatchObject({
      status: 'issued',
      loan: { borrower: 'Asha Kumari' },
    });
    const forTeacher = await ok(api('GET', `/library-books/titles/${l.book.id}`, teacher));
    expect(forTeacher.copyList[0].loan).toBeNull();
    // The same copy can't go out twice.
    const twice = await ok(issue(student(bilal), acc[0]!), 409);
    expect(twice.reason).toBe('issued');
    expect(twice.detail).toContain('Asha Kumari');
  });

  it('a scan of the book’s own barcode finds every copy, with who has each', async () => {
    const book = await ok(
      api('POST', '/library-books/titles', librarian, {
        title: 'The Psychology of Money',
        // From an older title page: the barcode on the back has the 13-digit form of it.
        isbn: '93-90166-26-8',
        copies: { count: 2, firstAccessionNo: 5001 },
      }),
      201,
    );
    const { data } = await ok(api('GET', '/library-books/copies/by-isbn/9789390166268', librarian));
    expect(data.map((c: { copy: { accessionNo: number } }) => c.copy.accessionNo)).toEqual([
      5001, 5002,
    ]);
    expect(data[0]).toMatchObject({ book: { id: book.id }, loan: null });
    const l = await ok(issue(student(bilal), 5002), 201);
    expect(
      (await ok(api('GET', '/library-books/copies/by-isbn/9390166268', librarian))).data,
    ).toHaveLength(2);
    const none = await ok(
      api('GET', '/library-books/copies/by-isbn/9780140328721', librarian),
      404,
    );
    expect(none.detail).toContain('ISBN');
    const out = await ok(api('GET', '/library-books/copies/by-isbn/9789390166268', librarian));
    expect(out.data[0].loan).toBeNull();
    expect(out.data[1].loan).toMatchObject({ id: l.id, borrower: { name: 'Bilal Kumari' } });
    // The catalogue search finds it by either form too.
    const found = await ok(api('GET', '/library-books/titles?q=9789390166268', librarian));
    expect(found.data[0].id).toBe(book.id);
    await ok(api('POST', `/library-books/loans/${l.id}/return`, librarian, {}));
    await ok(api('GET', '/library-books/copies/by-isbn/9789390166268', teacher), 403);
  });

  it('labels: copies in stock by number, book, or without a barcode of their own', async () => {
    const nos = async (q: string, token = librarian) =>
      (await ok(api('GET', `/library-books/copies/labels${q}`, token))).data.map(
        (c: { accessionNo: number }) => c.accessionNo,
      );
    expect(await nos('')).toEqual([...acc, 5001, 5002]);
    expect(await nos('?noIsbn=1')).toEqual(acc);
    expect(await nos(`?from=${acc[1]}&to=${acc[2]}`)).toEqual([acc[1], acc[2]]);
    const title = (await ok(api('GET', '/library-books/titles?q=psychology', librarian))).data[0];
    expect(await nos(`?titleId=${title.id}`)).toEqual([5001, 5002]);
    await ok(api('GET', '/library-books/copies/labels', teacher), 403);
  });

  it('stops at the limit, for children who left, and for withdrawn copies', async () => {
    await ok(issue(student(asha), acc[1]!), 201);
    const full = await ok(issue(student(asha), acc[2]!), 409);
    expect(full).toMatchObject({ reason: 'blocked', detail: 'Already has 2 of 2 books.' });
    expect((await ok(issue(student(gone), acc[2]!), 409)).detail).toContain('left');
    await ok(issue(student(bilal), 999_999), 404);
    const c = (await ok(api('GET', `/library-books/copies/by-accession/${acc[4]}`, librarian)))
      .copy;
    await ok(
      api('POST', `/library-books/copies/${c.id}/withdraw`, librarian, { reason: 'Water damage' }),
    );
    expect((await ok(issue(student(bilal), acc[4]!), 409)).reason).toBe('withdrawn');
    await ok(issue(student(bilal), acc[2]!, office), 403);
  });

  it('renews once from today, then no more', async () => {
    const r = await ok(api('POST', `/library-books/loans/${first}/renew`, librarian));
    expect(r).toMatchObject({ renewals: 1, canRenew: false });
    expect(
      (await ok(api('POST', `/library-books/loans/${first}/renew`, librarian), 409)).reason,
    ).toBe('renewals');
  });

  it('an overdue book blocks new loans and renewals and shows on the overdue list', async () => {
    const l = await ok(issue({ kind: 'staff', id: ravi }, acc[2]!), 201);
    expect(l.dueOn >= addDays(TODAY, 30)).toBe(true);
    await t.db.libraryLoan.update({
      where: { id: l.id },
      data: {
        issuedOn: new Date(`${addDays(TODAY, -33)}T00:00:00Z`),
        dueOn: new Date(`${addDays(TODAY, -3)}T00:00:00Z`),
      },
    });
    const b = await ok(api('GET', `/library-books/borrowers/staff/${ravi}`, librarian));
    expect(b).toMatchObject({
      limit: 3,
      days: 30,
      blocked: 'Has an overdue book: return it first.',
    });
    expect(b.loans[0]).toMatchObject({ daysLate: 3, canRenew: false });
    expect(
      (await ok(api('POST', `/library-books/loans/${l.id}/renew`, librarian), 409)).reason,
    ).toBe('overdue');
    expect((await ok(issue({ kind: 'staff', id: ravi }, acc[3]!), 409)).reason).toBe('blocked');
    const overdue = await ok(api('GET', '/library-books/loans?view=overdue', office));
    expect(overdue.data.map((x: { id: string }) => x.id)).toEqual([l.id]);
    expect(overdue.counts).toEqual({ out: 3, overdue: 1 });

    // Returned 3 days late: the copy is back on the shelf.
    // Staff are never fined.
    const back = await ok(api('POST', `/library-books/loans/${l.id}/return`, librarian, {}));
    expect(back).toMatchObject({
      returnedOn: TODAY,
      daysLate: 3,
      canRenew: false,
      outcome: 'returned',
      finePaise: 0,
    });
    await ok(api('POST', `/library-books/loans/${l.id}/return`, librarian, {}), 409);
    const look = await ok(api('GET', `/library-books/copies/by-accession/${acc[2]}`, librarian));
    expect(look).toMatchObject({ copy: { status: 'available', loan: null }, loan: null });
    expect((await ok(api('GET', '/library-books/loans?view=returned', librarian))).data[0].id).toBe(
      l.id,
    );
    const audits = await t.db.auditLog.findMany({
      where: {
        action: { startsWith: 'library-books.loan.' },
        // Only this file's loans (audit rows outlive the reset between files).
        entityId: {
          in: (await t.db.libraryLoan.findMany({ select: { id: true } })).map((x) => x.id),
        },
      },
      select: { action: true },
    });
    expect(new Set(audits.map((a) => a.action))).toEqual(
      new Set([
        'library-books.loan.issue',
        'library-books.loan.renew',
        'library-books.loan.return',
      ]),
    );
  });
});
