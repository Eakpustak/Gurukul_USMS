import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/** Library books slice 1 (library-books.md): catalogue, copies, accession numbers, Librarian. */
let t: TestApp;
let librarian: string;
let principal: string;
let office: string;
let teacher: string;
let parent: string;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'library-books']) await setModule(t, m, true);
  await allowParentPasswords(t);
  librarian = (await login(t.app, (await createUser(t.db, 'librarian')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('library books — catalogue (slice 1)', () => {
  let godan: string;

  it('the librarian adds a book with copies numbered from 1', async () => {
    const b = await ok(
      api('POST', '/library-books/titles', librarian, {
        title: '  Godan ',
        authors: 'Premchand',
        publisher: 'Rajkamal',
        year: 1936,
        isbn: '978 93 5290 440 2',
        language: 'Hindi',
        subject: 'Hindi novels',
        copies: {
          count: 3,
          shelf: 'H-2',
          pricePaise: 29_500,
          acquiredOn: '2026-06-01',
          billNo: 'B-77',
        },
      }),
      201,
    );
    godan = b.id;
    expect(b).toMatchObject({
      title: 'Godan',
      isbn: '9789352904402',
      copies: 3,
      available: 3,
      canManage: true,
    });
    expect(b.copyList.map((c: { accessionNo: number }) => c.accessionNo)).toEqual([1, 2, 3]);
    expect(b.copyList[0]).toMatchObject({
      shelf: 'H-2',
      pricePaise: 29_500,
      source: 'purchase',
      status: 'available',
    });
    const [a] = await audits('library-books.title.create');
    expect(a?.after).toMatchObject({ copies: 3, first: 1, last: 3 });
  });

  it('old stock keeps its register numbers; taken numbers are refused', async () => {
    const b = await ok(
      api('POST', '/library-books/titles', librarian, {
        title: 'Wings of Fire',
        authors: 'A. P. J. Abdul Kalam',
        isbn: '81-7371-505-X',
        copies: {
          count: 2,
          firstAccessionNo: 1001,
          source: 'donation',
          sourceName: 'Class of 2019',
        },
      }),
      201,
    );
    expect(b.copyList.map((c: { accessionNo: number }) => c.accessionNo)).toEqual([1001, 1002]);
    const clash = await ok(
      api('POST', `/library-books/titles/${godan}/copies`, librarian, {
        count: 3,
        firstAccessionNo: 1000,
      }),
      409,
    );
    expect(clash.taken).toEqual([1001, 1002]);
    // Next free number follows the highest one.
    const more = await ok(
      api('POST', `/library-books/titles/${godan}/copies`, librarian, { count: 1 }),
      201,
    );
    expect(more.copyList.at(-1).accessionNo).toBe(1003);
    expect(more.copies).toBe(4);
  });

  it('checks ISBNs and keeps one book per ISBN', async () => {
    await ok(
      api('POST', '/library-books/titles', librarian, {
        title: 'X',
        isbn: '9789352904405',
        copies: { count: 1 },
      }),
      400,
    );
    const dup = await ok(
      api('POST', '/library-books/titles', librarian, {
        title: 'Godan (again)',
        isbn: '9789352904402',
        copies: { count: 1 },
      }),
      409,
    );
    expect(dup).toMatchObject({ reason: 'isbn_taken', titleId: godan });
  });

  it('search finds by title, author, ISBN and accession number', async () => {
    const by = async (q: string) =>
      (await ok(api('GET', `/library-books/titles?q=${encodeURIComponent(q)}`, teacher))).data.map(
        (b: { title: string }) => b.title,
      );
    expect(await by('godan')).toEqual(['Godan']);
    expect(await by('kalam')).toEqual(['Wings of Fire']);
    expect(await by('817371505X')).toEqual(['Wings of Fire']);
    expect(await by('1002')).toEqual(['Wings of Fire']);
    const all = await ok(api('GET', '/library-books/titles', office));
    expect(all).toMatchObject({
      total: 2,
      totals: { titles: 2, copies: 6, available: 6 },
      nextAccessionNo: 1004,
      canManage: false,
    });
  });

  it('copies are changed and withdrawn with a reason, never deleted; reinstated by mistake', async () => {
    const b = await ok(api('GET', `/library-books/titles/${godan}`, principal));
    const c = b.copyList[0];
    const moved = await ok(
      api('PUT', `/library-books/copies/${c.id}`, librarian, {
        shelf: 'H-3',
        pricePaise: 30_000,
        source: 'purchase',
      }),
    );
    expect(moved.copyList[0]).toMatchObject({ shelf: 'H-3', pricePaise: 30_000 });
    await ok(
      api('POST', `/library-books/copies/${c.id}/withdraw`, librarian, { reason: 'x' }),
      400,
    );
    const w = await ok(
      api('POST', `/library-books/copies/${c.id}/withdraw`, librarian, {
        reason: 'Pages torn out',
      }),
    );
    expect(w.copyList[0]).toMatchObject({ status: 'withdrawn', withdrawnReason: 'Pages torn out' });
    expect(w).toMatchObject({ copies: 3, available: 3 });
    await ok(
      api('POST', `/library-books/copies/${c.id}/withdraw`, librarian, { reason: 'Again' }),
      409,
    );
    const back = await ok(api('POST', `/library-books/copies/${c.id}/reinstate`, principal));
    expect(back.copyList[0]).toMatchObject({ status: 'available', withdrawnReason: null });
    expect(await audits('library-books.copy.withdraw')).toHaveLength(1);
  });

  it('only the librarian and principal change the catalogue; parents see nothing', async () => {
    await ok(
      api('POST', '/library-books/titles', office, { title: 'X', copies: { count: 1 } }),
      403,
    );
    await ok(
      api('POST', '/library-books/titles', teacher, { title: 'X', copies: { count: 1 } }),
      403,
    );
    await ok(api('PUT', `/library-books/titles/${godan}`, teacher, { title: 'X' }), 403);
    await ok(api('GET', '/library-books/titles', parent), 403);
    const changed = await ok(
      api('PUT', `/library-books/titles/${godan}`, principal, {
        title: 'Godan',
        authors: 'Munshi Premchand',
        isbn: '9789352904402',
      }),
    );
    expect(changed.authors).toBe('Munshi Premchand');
    const [u] = await audits('library-books.title.update');
    expect(u?.after).toEqual(expect.objectContaining({ authors: 'Munshi Premchand' }));
  });
});
