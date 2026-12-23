import { afterEach, describe, expect, it } from 'vitest';
import {
  type Bootstrap,
  ATTENDANCE_STATUS_LABEL,
  CONSENT_STATE_LABEL,
  DIARY_LINE_KIND_LABEL,
  EVENT_CATEGORY_LABEL,
  HEALTH_FIELD_LABEL,
  HOMEWORK_MARK_LABEL,
  HOSTEL_OUTING_KIND_LABEL,
  HOSTEL_OUTING_STATUS_LABEL,
  LEAVE_STATUS_LABEL,
  LIBRARY_CATEGORY_LABEL,
  PARENT_LOGIN_METHOD_LABEL,
  PAYMENT_MODE_LABEL,
  RELATION_LABEL,
  RESULT_OUTCOME_LABEL,
  VEHICLE_KIND_LABEL,
} from '@usms/shared';
import { THEMES } from '@usms/ui';
import { formatDate, formatToday, timeAgo } from './format';
import { choicesOf, languageOf } from '../app/shell/LanguagePicker';
import { chosenLanguage, rememberLanguage, setLanguage, t } from './i18n';
import hi from './i18n/hi';
import odia from './i18n/or';
import { SERVER_TEXTS } from './i18n/server-texts';

const sources = import.meta.glob<string>(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The API's code, to check the server messages translated here still exist. */
const apiSources = import.meta.glob<string>(
  ['../../../api/src/**/*.ts', '!../../../api/src/**/*.test.ts', '!../../../api/src/generated/**'],
  { query: '?raw', import: 'default', eager: true },
);

/** Every text given to `t('…')` in the app, and the labels that are translated by value. */
const used = new Set<string>();
for (const [file, code] of Object.entries(sources)) {
  if (!/import \{[^}]*\bt\b[^}]*\} from '[./]*(lib\/)?i18n'/.test(code)) continue;
  if (file.endsWith('/lib/i18n.ts')) continue;
  for (const m of code.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) used.add(m[1]!);
}
for (const text of SERVER_TEXTS) used.add(text);
for (const theme of THEMES) used.add(theme.label);
for (const page of ['Dashboard', 'Notices', 'Events']) used.add(page);
for (const labels of [
  ATTENDANCE_STATUS_LABEL,
  CONSENT_STATE_LABEL,
  DIARY_LINE_KIND_LABEL,
  EVENT_CATEGORY_LABEL,
  HEALTH_FIELD_LABEL,
  HOMEWORK_MARK_LABEL,
  HOSTEL_OUTING_KIND_LABEL,
  HOSTEL_OUTING_STATUS_LABEL,
  LEAVE_STATUS_LABEL,
  LIBRARY_CATEGORY_LABEL,
  PARENT_LOGIN_METHOD_LABEL,
  PAYMENT_MODE_LABEL,
  RELATION_LABEL,
  RESULT_OUTCOME_LABEL,
  VEHICLE_KIND_LABEL,
])
  for (const label of Object.values(labels)) used.add(label);
for (const label of ['Paid', 'Waiting to clear', 'Didn’t clear', 'Cancelled']) used.add(label);

const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

afterEach(() => setLanguage('en', {}));

describe('parent app languages', () => {
  it('remembers the language chosen before signing in, and ignores anything else', () => {
    localStorage.removeItem('usms.lang');
    expect(chosenLanguage()).toBeNull();
    rememberLanguage('or');
    expect(chosenLanguage()).toBe('or');
    localStorage.setItem('usms.lang', 'fr');
    expect(chosenLanguage()).toBeNull();
    localStorage.removeItem('usms.lang');
  });
  it('translates only server messages the API still sends word for word', () => {
    const api = Object.values(apiSources).join('\n');
    const quoted = (text: string) =>
      [`'${text.replace(/'/g, "\\'")}'`, `"${text}"`].some((q) => api.includes(q));
    expect(SERVER_TEXTS.filter((text) => !quoted(text))).toEqual([]);
  });
  it('finds the texts in the code', () => {
    expect(used.size).toBeGreaterThan(200);
  });
  it.each([
    ['Hindi', hi],
    ['Odia', odia],
  ])('%s has every text, with the same blanks to fill', (_, dict) => {
    expect([...used].filter((k) => !dict[k])).toEqual([]);
    expect(Object.keys(dict).filter((k) => `${slots(k)}` !== `${slots(dict[k]!)}`)).toEqual([]);
  });
  it('translates, fills blanks, and falls back to English', () => {
    expect(t('Show all {n}', { n: 7 })).toBe('Show all 7');
    setLanguage('hi', hi);
    expect(t('Show all {n}', { n: 7 })).toBe('सभी 7 दिखाएँ');
    expect(t('Not in any dictionary')).toBe('Not in any dictionary');
    expect(formatDate('2026-12-09')).toMatch(/9.*2026/);
  });

  it('writes dates in Odia without help from the browser', () => {
    setLanguage('or', odia);
    expect(formatDate('2026-12-09')).toBe('9 ଡିସେମ୍ବର 2026');
    // 20:00 UTC on Friday is already Saturday in India.
    const late = new Date('2026-12-18T20:00:00Z');
    expect(formatToday(late)).toMatch(/ଶନିବାର.*19 ଡିସେମ୍ବର/);
    expect(timeAgo(new Date(late.getTime() - 300_000), late.getTime())).toBe('5 ମିନିଟ୍ ପୂର୍ବେ');
  });

  it('is for parents, and only in languages the school has', () => {
    const boot = (roles: string[], locale: string, parentLanguages: string[]) =>
      ({ user: { roles, locale }, settings: { parentLanguages } }) as unknown as Bootstrap;
    expect(languageOf(boot(['parent'], 'or', ['hi', 'or']))).toBe('or');
    expect(languageOf(boot(['parent'], 'or', ['hi']))).toBe('en');
    expect(languageOf(boot(['parent', 'teacher'], 'or', ['or']))).toBe('en');
    expect(choicesOf(boot(['parent'], 'en', []))).toEqual([]);
    expect(choicesOf(boot(['parent'], 'en', ['hi']))).toEqual(['en', 'hi']);
    expect(languageOf(undefined)).toBe('en');
  });
});
