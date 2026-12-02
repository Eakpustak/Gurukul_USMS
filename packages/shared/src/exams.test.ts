import { describe, expect, it } from 'vitest';
import { MarkEntrySchema, markText, parseMarkCell } from './schemas/exams.js';

describe('mark cells (exams slice 2, rules in exams.md §13)', () => {
  it('reads empty, codes in any case, whole and half marks', () => {
    expect(parseMarkCell('  ', 80, false)).toEqual({
      ok: true,
      value: { marks: null, code: null },
    });
    expect(parseMarkCell('ab', 80, false)).toEqual({
      ok: true,
      value: { marks: null, code: 'AB' },
    });
    expect(parseMarkCell(' Ml ', 80, false)).toEqual({
      ok: true,
      value: { marks: null, code: 'ML' },
    });
    expect(parseMarkCell('0', 80, false)).toEqual({ ok: true, value: { marks: 0, code: null } });
    expect(parseMarkCell('80', 80, false)).toEqual({ ok: true, value: { marks: 80, code: null } });
    expect(parseMarkCell('32.5', 80, true)).toEqual({
      ok: true,
      value: { marks: 32.5, code: null },
    });
    expect(parseMarkCell('32,5', 80, true)).toEqual({
      ok: true,
      value: { marks: 32.5, code: null },
    });
    expect(parseMarkCell('40.0', 80, false)).toEqual({
      ok: true,
      value: { marks: 40, code: null },
    });
  });

  it('refuses over max, halves when whole only, quarters, negatives and words', () => {
    expect(parseMarkCell('81', 80, true)).toEqual({ ok: false, message: 'More than 80' });
    expect(parseMarkCell('32.5', 80, false)).toEqual({ ok: false, message: 'Whole marks only' });
    expect(parseMarkCell('32.25', 80, true)).toEqual({
      ok: false,
      message: 'Whole or half marks only',
    });
    expect(parseMarkCell('-1', 80, true).ok).toBe(false);
    expect(parseMarkCell('absent', 80, true).ok).toBe(false);
  });

  it('round-trips through the grid text', () => {
    expect(markText({ marks: 32.5, code: null })).toBe('32.5');
    expect(markText({ marks: null, code: 'EX' })).toBe('EX');
    expect(markText({ marks: null, code: null })).toBe('');
  });

  it('entry: marks or a code, never both; halves at most', () => {
    const id = '0190a0a0-0000-7000-8000-000000000001';
    expect(MarkEntrySchema.safeParse({ studentId: id, marks: 5, code: 'AB' }).success).toBe(false);
    expect(MarkEntrySchema.safeParse({ studentId: id, marks: 5.25, code: null }).success).toBe(
      false,
    );
    expect(MarkEntrySchema.safeParse({ studentId: id, marks: null, code: null }).success).toBe(
      true,
    );
  });
});
