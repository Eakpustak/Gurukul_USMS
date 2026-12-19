const BROWSERS: Array<[RegExp, string]> = [
  [/Edg/, 'Edge'],
  [/OPR|Opera/, 'Opera'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
];
const SYSTEMS: Array<[RegExp, string]> = [
  [/Android/, 'Android'],
  [/iPhone|iPad/, 'iPhone or iPad'],
  [/Windows/, 'Windows'],
  [/Mac OS/, 'Mac'],
  [/Linux|CrOS/, 'Linux'],
];
const match = (list: Array<[RegExp, string]>, ua: string) => list.find(([re]) => re.test(ua))?.[1];

/** "Chrome on Windows" from a browser's user agent; only to help a person recognise it. */
export function deviceName(ua: string | null): string {
  const browser = match(BROWSERS, ua ?? '');
  const system = match(SYSTEMS, ua ?? '');
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'An unknown device';
}
