import { isbnForms, type LibraryBookInfo } from '@usms/shared';

/**
 * Book details and covers from Open Library (openlibrary.org): free, no key. Only the ISBN is
 * sent, never anything about the school or a person. The server asks, not the browser.
 */
const DETAILS = 'https://openlibrary.org/api/books';
const COVERS = 'https://covers.openlibrary.org/b/isbn';
const TIMEOUT_MS = 8_000;
const COVER_MAX = 2 * 1024 * 1024;
/** Smaller than this is a blank placeholder, not a cover. */
const COVER_MIN = 1_000;

type Found = Omit<LibraryBookInfo, 'existing'>;
const nothing = (status: 'not_found' | 'unavailable'): Found => ({
  status,
  title: null,
  authors: null,
  publisher: null,
  year: null,
  cover: null,
});

const get = (url: string) =>
  globalThis.fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'library-catalogue/1.0' },
  });

const text = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
  return s || null;
};
const names = (v: unknown, max: number) =>
  text(
    Array.isArray(v)
      ? v
          .map((x) => text((x as { name?: unknown } | null)?.name, max))
          .filter(Boolean)
          .join(', ')
      : null,
    max,
  );

async function cover(isbn: string): Promise<Found['cover']> {
  const res = await get(`${COVERS}/${isbn}-L.jpg?default=false`);
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !/^image\/(jpeg|png)/.test(type)) return null;
  if (Number(res.headers.get('content-length') ?? 0) > COVER_MAX) return null;
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < COVER_MIN || data.length > COVER_MAX) return null;
  const png = type.startsWith('image/png');
  return {
    fileName: `${isbn}.${png ? 'png' : 'jpg'}`,
    mime: png ? 'image/png' : 'image/jpeg',
    file: data.toString('base64'),
  };
}

export async function findBookInfo(isbn: string): Promise<Found> {
  const keys = isbnForms(isbn).map((i) => `ISBN:${i}`);
  // The cover is a bonus: without it the details still help, and the other way round.
  const [details, picture] = await Promise.allSettled([
    get(`${DETAILS}?bibkeys=${keys.join(',')}&jscmd=data&format=json`).then(async (res) => {
      if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
      return (await res.json()) as Record<string, Record<string, unknown>>;
    }),
    cover(isbn),
  ]);
  const image = picture.status === 'fulfilled' ? picture.value : null;
  if (details.status === 'rejected')
    return image
      ? { ...nothing('not_found'), status: 'found', cover: image }
      : nothing('unavailable');
  const b = keys.map((k) => details.value[k]).find(Boolean);
  if (!b && !image) return nothing('not_found');
  const year = Number(/\b(1[89]\d\d|20\d\d)\b/.exec(String(b?.publish_date ?? ''))?.[1]);
  return {
    status: 'found',
    title: text(b?.title, 200),
    authors: names(b?.authors, 200),
    publisher: names(b?.publishers, 120),
    year: year && year <= new Date().getFullYear() ? year : null,
    cover: image,
  };
}
