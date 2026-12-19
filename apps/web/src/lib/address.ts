/**
 * Where the API is. Empty on the website, which is served from the same address; the phone app
 * (ADR-030) is built with `VITE_API_URL=https://…`. Always ask here: a bare `/api/…` would look
 * inside the app's own files.
 */
const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
export const apiBase = API_URL;
export const apiUrl = (path: string) => `${API_URL}${path}`;

/** A page or webhook other people open: never the app's own address, which only exists inside it. */
export const publicUrl = (path: string) => `${API_URL || window.location.origin}${path}`;

const FILE = '/api/v1/files/';
/** A link to a photo or file on the API, with or without its address. */
export const isFileLink = (href: string, base = API_URL) => href.startsWith(`${base}${FILE}`);

/**
 * The API gives links to photos and files without its address (`/api/v1/files/…`). Where the API
 * is elsewhere they get it here, in every answer, so no screen has to think about it.
 */
export function withFileLinks<T>(data: T, base = API_URL): T {
  if (!base) return data;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.startsWith(FILE) ? `${base}${v}` : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(data) as T;
}
