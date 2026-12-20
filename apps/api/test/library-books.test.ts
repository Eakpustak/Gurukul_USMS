import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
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

describe('library books — ISBN lookup and covers (issue #52)', () => {
  const ISBN = '9789390166268';
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(2_000),
  ]);
  const asked: string[] = [];
  /** Stands in for Open Library: tests never go out to the internet. */
  const catalogue = (details: () => Response, cover: () => Response) =>
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return url.startsWith('https://covers.openlibrary.org/') ? cover() : details();
    });
  const known = () =>
    Response.json({
      [`ISBN:${ISBN}`]: {
        title: 'The Psychology  Of Money',
        authors: [{ name: 'Morgan Housel' }],
        publishers: [{ name: 'Jaico' }],
        publish_date: 'Jun 24, 2020',
      },
    });
  const picture = () => new Response(PNG, { headers: { 'content-type': 'image/png' } });
  const none = () => new Response('', { status: 404 });
  const info = (token = librarian, isbn = ISBN) =>
    api('GET', `/library-books/book-info/${isbn}`, token);
  afterEach(() => {
    vi.unstubAllGlobals();
    asked.length = 0;
  });

  it('finds the details and the cover, asking only Open Library', async () => {
    catalogue(known, picture);
    expect(await ok(info(librarian, '978-93-90166-26-8'))).toEqual({
      status: 'found',
      title: 'The Psychology Of Money',
      authors: 'Morgan Housel',
      publisher: 'Jaico',
      year: 2020,
      cover: { fileName: `${ISBN}.png`, mime: 'image/png', file: PNG.toString('base64') },
      existing: null,
    });
    expect(asked).toHaveLength(2);
    for (const u of asked) expect(u).toMatch(/^https:\/\/(covers\.)?openlibrary\.org\//);
  });

  it('says so when the book is unknown or the catalogue is down', async () => {
    catalogue(() => Response.json({}), none);
    expect(await ok(info())).toMatchObject({ status: 'not_found', title: null, cover: null });
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await ok(info())).toMatchObject({ status: 'unavailable', cover: null });
    catalogue(known, () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    expect(await ok(info())).toMatchObject({ status: 'found', cover: null });
  });

  it('only for those who add books, and only for a real ISBN', async () => {
    catalogue(known, picture);
    await ok(info(teacher), 403);
    await ok(info(librarian, '9789390166267'), 400);
    expect(asked).toEqual([]);
  });

  it('a cover is saved, replaced and removed; the book is then found as existing', async () => {
    const b = await ok(
      api('POST', '/library-books/titles', librarian, {
        title: 'The Psychology of Money',
        isbn: ISBN,
        copies: { count: 1 },
      }),
      201,
    );
    expect(b.coverUrl).toBeNull();
    const url = `/library-books/titles/${b.id}/cover`;
    const body = { fileName: 'c.png', file: PNG.toString('base64') };
    await ok(api('PUT', url, teacher, body), 403);
    const bad = { fileName: 'c.png', file: Buffer.from('<svg onload=x>....').toString('base64') };
    await ok(api('PUT', url, librarian, bad), 400);

    const first = await ok(api('PUT', url, librarian, body));
    const img = await t.app.inject({ method: 'GET', url: first.coverUrl });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    const second = await ok(api('PUT', url, librarian, body));
    expect(second.coverUrl).not.toBe(first.coverUrl);
    expect((await t.app.inject({ method: 'GET', url: first.coverUrl })).statusCode).toBe(404);
    const list = await ok(api('GET', `/library-books/titles?q=${ISBN}`, teacher));
    expect(list.data[0].coverUrl).toContain('/api/v1/files/');

    catalogue(known, picture);
    expect((await ok(info())).existing).toEqual({ id: b.id, title: 'The Psychology of Money' });

    expect((await ok(api('DELETE', url, librarian))).coverUrl).toBeNull();
    expect(await audits('library-books.cover.set')).toHaveLength(2);
    expect(await audits('library-books.cover.remove')).toHaveLength(1);
  });
});
