import {
  MobileSchoolSchema,
  SchoolCodeSchema,
  type AppVersion,
  type MobileSchool,
} from '@usms/shared';
import { apiUrl } from '../../lib/address';
import { readJson } from '../../lib/api-error';
import { postJson } from '../../lib/session';

/** What a sign-in page shows anyway; nothing secret. The chosen code itself is in secure storage. */
const KEY = 'gurukul.school';
export type SavedSchool = Pick<MobileSchool, 'slug' | 'name'>;

export function savedSchool(): SavedSchool | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedSchool | null;
    return typeof s?.slug === 'string' && typeof s.name === 'string' ? s : null;
  } catch {
    return null;
  }
}
export const rememberSchool = (s: SavedSchool) =>
  localStorage.setItem(KEY, JSON.stringify({ slug: s.slug, name: s.name }));

/** Only a code is accepted, typed or scanned: never an address to go to. */
export function schoolCode(text: string): string | null {
  const r = SchoolCodeSchema.safeParse({ code: text });
  return r.success ? r.data.code : null;
}

export async function findSchool(code: string): Promise<MobileSchool> {
  const res = await postJson('/api/v1/mobile/schools/resolve', { code }, { credentials: 'omit' });
  return MobileSchoolSchema.parse(await readJson(res));
}

/** Nothing may stop the app from opening here: no answer means no update. */
export async function checkVersion(version: string): Promise<AppVersion | null> {
  try {
    const res = await fetch(apiUrl(`/api/v1/app-version?version=${encodeURIComponent(version)}`), {
      credentials: 'omit',
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? ((await res.json()) as AppVersion) : null;
  } catch {
    return null;
  }
}

/** Leaves nothing of one school for the next; only the light or dark choice is the person's own. */
export function forgetSchool() {
  const theme = localStorage.getItem('usms.theme');
  localStorage.clear();
  sessionStorage.clear();
  if (theme) localStorage.setItem('usms.theme', theme);
}
