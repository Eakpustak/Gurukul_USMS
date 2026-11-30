import { z } from 'zod';

/**
 * Number series (admission no., fee receipt no.) as patterns with tokens:
 *   {SEQ} or {SEQ:4}  running number, optionally zero-padded (4 → 0001)
 *   {YYYY} / {YY}     the academic year's start year (2026 / 26)
 *   {AY}              the academic year label (2026-27)
 * Anything else is literal text: letters, digits, "-" and "/".
 */
export const NUMBER_SERIES = ['admission', 'receipt'] as const;
export type NumberSeriesKey = (typeof NUMBER_SERIES)[number];
export const RESETS = ['never', 'yearly'] as const;
export type Reset = (typeof RESETS)[number];

/** Format used until the school changes it. Receipts: one series a year (fees.md §13). */
export const NUMBER_SERIES_DEFAULT: Record<NumberSeriesKey, { pattern: string; reset: Reset }> = {
  admission: { pattern: '{SEQ}', reset: 'never' },
  receipt: { pattern: '{AY}/{SEQ:6}', reset: 'yearly' },
};

const TOKEN = /\{(SEQ(?::(\d))?|YYYY|YY|AY)\}/g;

export interface YearContext {
  /** "2026-27" */
  label: string;
  /** 2026 */
  startYear: number;
}

/** Problems with a pattern, or [] if it's fine. */
export function patternProblems(pattern: string, reset: Reset): string[] {
  const out: string[] = [];
  const seqs = [...pattern.matchAll(/\{SEQ(?::(\d))?\}/g)];
  if (seqs.length !== 1) out.push('Use {SEQ} exactly once — it is the running number.');
  for (const m of seqs) {
    const pad = m[1] ? Number(m[1]) : 0;
    if (pad > 8) out.push('Pad the number to at most 8 digits, e.g. {SEQ:4}.');
  }
  const literal = pattern.replace(TOKEN, '');
  if (/\{|\}/.test(literal)) out.push('Unknown token. Use {SEQ}, {SEQ:4}, {YYYY}, {YY} or {AY}.');
  else if (!/^[A-Za-z0-9/-]*$/.test(literal))
    out.push('Only letters, digits, "-" and "/" are allowed around the tokens.');
  if (reset === 'yearly' && !/\{(YYYY|YY|AY)\}/.test(pattern)) {
    out.push(
      'Numbers that restart every year need the year in them ({YYYY}, {YY} or {AY}), or they would repeat.',
    );
  }
  if (formatNumber(pattern, 99999999, { label: '2026-27', startYear: 2026 }).length > 30) {
    out.push('The number would be longer than 30 characters.');
  }
  return out;
}

export function formatNumber(pattern: string, seq: number, year: YearContext): string {
  return pattern
    .replace(TOKEN, (_, tok: string, pad?: string) => {
      if (tok.startsWith('SEQ')) return String(seq).padStart(pad ? Number(pad) : 0, '0');
      if (tok === 'YYYY') return String(year.startYear);
      if (tok === 'YY') return String(year.startYear % 100).padStart(2, '0');
      return year.label;
    })
    .toUpperCase();
}

/** Counter bucket: one for ever, or one per academic year. */
export const periodOf = (reset: Reset, year: YearContext) => (reset === 'yearly' ? year.label : '');

export const RECEIPT_NUMBERING_PRESETS: Array<{ pattern: string; reset: Reset; label: string }> = [
  { pattern: '{AY}/{SEQ:6}', reset: 'yearly', label: '2026-27/000001 (restarts yearly)' },
  { pattern: 'R-{YYYY}-{SEQ:5}', reset: 'yearly', label: 'R-2026-00001 (restarts yearly)' },
  { pattern: '{YY}/{SEQ:4}', reset: 'yearly', label: '26/0001 (restarts yearly)' },
];

export const NUMBERING_PRESETS: Array<{ pattern: string; reset: Reset; label: string }> = [
  { pattern: '{SEQ}', reset: 'never', label: '1, 2, 3' },
  { pattern: 'ADM-{SEQ:4}', reset: 'never', label: 'ADM-0001' },
  { pattern: '{YYYY}-{SEQ}', reset: 'yearly', label: '2026-1 (restarts yearly)' },
  { pattern: 'ST-{YYYY}-{SEQ:4}', reset: 'yearly', label: 'ST-2026-0001 (restarts yearly)' },
  { pattern: '{YYYY}/{SEQ:3}', reset: 'never', label: '2026/001' },
];

/* --------------------------------------------------------------- contracts */

export const NumberSeriesSchema = z.object({
  key: z.enum(NUMBER_SERIES),
  pattern: z.string(),
  reset: z.enum(RESETS),
  /** The next running number for the current period. */
  nextValue: z.number().int(),
  /** What the next number looks like now (current academic year). */
  preview: z.string().nullable(),
});
export type NumberSeries = z.infer<typeof NumberSeriesSchema>;
export const NumberingSchema = z.object({ data: z.array(NumberSeriesSchema) });

export const NumberSeriesPutSchema = z
  .object({
    pattern: z.string().trim().min(1, 'Enter a pattern').max(40),
    reset: z.enum(RESETS),
    /** Optional: continue from this number (e.g. after moving from another system). */
    nextValue: z.number().int().min(1).max(99_999_999).optional(),
  })
  .superRefine((v, c) => {
    for (const message of patternProblems(v.pattern, v.reset)) {
      c.addIssue({ code: 'custom', path: ['pattern'], message });
    }
  });
export type NumberSeriesPut = z.input<typeof NumberSeriesPutSchema>;
