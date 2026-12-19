/**
 * Passwords people try first (SECURITY.md §2). A length rule alone lets "password@123" and
 * "9876543210" through. This catches a well-known word with digits or symbols around it, runs of
 * keys, repeats and numbers only. It works offline: no password, or part of one, leaves the app.
 */
const WORDS = [
  'password',
  'passw',
  'welcome',
  'admin',
  'administrator',
  'superadmin',
  'letmein',
  'qwerty',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'iloveyou',
  'sunshine',
  'princess',
  'football',
  'cricket',
  'superman',
  'batman',
  'monkey',
  'dragon',
  'master',
  'login',
  'secret',
  'changeme',
  'default',
  'test',
  'user',
  'guest',
  'root',
  'abc',
  'abcd',
  'abcdef',
  'india',
  'bharat',
  'hindustan',
  'krishna',
  'ganesh',
  'jaihind',
  'jaishreeram',
  'school',
  'myschool',
  'teacher',
  'principal',
  'accountant',
  'student',
  'office',
  'gurukul',
  'eakpustak',
  'computer',
  'internet',
  'google',
  'facebook',
  'whatsapp',
  'mobile',
  'samsung',
  'family',
  'mother',
  'father',
  'temp',
  'temporary',
];
const KNOWN = new Set([
  ...WORDS,
  ...WORDS.map((w) => `my${w}`),
  ...WORDS.map((w) => `new${w}`),
  ...WORDS.map((w) => `the${w}`),
]);
const LEET: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '0': 'o',
  $: 's',
  '5': 's',
  '7': 't',
};
const RUNS = [
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
  '01234567890',
  '1qaz2wsx3edc4rfv5tgb',
];

const isKnown = (letters: string) => {
  if (KNOWN.has(letters)) return true;
  // "passwordpassword", "adminadmin"
  const half = letters.slice(0, letters.length / 2);
  return letters.length > 0 && half + half === letters && KNOWN.has(half);
};

export function isWeakPassword(password: string): boolean {
  const p = password.toLowerCase().replace(/\s+/g, '');
  if (/^\d+$/.test(p)) return true; // phone numbers, dates, 1234567890
  if (/^(.{1,4}?)\1+.{0,3}$/.test(p)) return true; // aaaaaaaaaa, abab…, 123123123
  if (RUNS.some((r) => r.includes(p) || [...r].reverse().join('').includes(p))) return true;
  const edges = (s: string) => s.replace(/^[^a-z]+|[^a-z]+$/g, '');
  const leet = (s: string) => [...s].map((c) => LEET[c] ?? c).join('');
  return (
    isKnown(edges(p)) ||
    // p@ssw0rd#2026: digits and symbols at the end go first, then look-alikes become letters.
    isKnown(leet(p.replace(/^[^a-z@$]+|[^a-z]+$/g, '')).replace(/[^a-z]/g, '')) ||
    // school@admin123, welcome_india
    edges(p)
      .split(/[^a-z]+/)
      .every((w) => w === '' || KNOWN.has(w))
  );
}
export const WEAK_PASSWORD_MESSAGE =
  'That password is easy to guess. Try three or four unrelated words.';
