import { describe, expect, it } from 'vitest';
import {
  COSCH_STARTERS,
  CoschAreaInputSchema,
  ExamPaperInputSchema,
  GRADE_PRESETS,
  GradeScaleInputSchema,
  MarkEntrySchema,
  gradeFor,
  markText,
  paperFromParts,
  parseMarkCell,
  sectionRanks,
  studentResult,
} from './schemas/exams.js';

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

describe('grading (exams slice 4, rules in exams.md §13)', () => {
  const bands = GRADE_PRESETS[0]!.bands;
  it('a percentage falls in the highest band it reaches', () => {
    expect(gradeFor(100, bands)?.grade).toBe('A1');
    expect(gradeFor(91, bands)?.grade).toBe('A1');
    expect(gradeFor(90.9, bands)?.grade).toBe('A2');
    expect(gradeFor(33, bands)?.grade).toBe('D');
    expect(gradeFor(32.5, bands)?.grade).toBe('E');
    expect(gradeFor(0, bands)?.grade).toBe('E');
    expect(gradeFor(50, [])).toBeNull();
  });

  it('presets are valid scales', () => {
    for (const p of GRADE_PRESETS)
      expect(GradeScaleInputSchema.safeParse({ name: p.name, bands: p.bands }).success).toBe(true);
  });

  it('refuses a scale without a 0 % band, twice-used grades or minimums', () => {
    const bad = (b: object[]) =>
      GradeScaleInputSchema.safeParse({ name: 'X scale', bands: b }).error?.issues.map(
        (i) => i.message,
      );
    expect(
      bad([
        { minPercent: 50, grade: 'A' },
        { minPercent: 10, grade: 'B' },
      ]),
    ).toContain('The lowest band must start at 0 %');
    expect(
      bad([
        { minPercent: 50, grade: 'A' },
        { minPercent: 0, grade: 'a' },
      ]),
    ).toContain('Used twice');
    expect(
      bad([
        { minPercent: 0, grade: 'A' },
        { minPercent: 0, grade: 'B' },
      ]),
    ).toContain('Used twice');
  });
});

describe('results (exams slice 5, rules §13 (2), (5)–(7))', () => {
  const bands = GRADE_PRESETS[0]!.bands;
  const rules = { overallPassPercent: 33, compartmentMaxPapers: 2 };
  type Cell = { marks: number | null; code: 'AB' | 'ML' | 'EX' | null };
  const run = (
    parts: Array<{ weight: number; bestOf?: number | null; examIds: string[] }>,
    papers: Record<string, { maxMarks: number; passMarks: number | null }>,
    marks: Record<string, Cell | number>,
    subjectIds = ['ENG', 'MATH'],
  ) =>
    studentResult({
      parts: parts.map((p) => ({ bestOf: null, ...p })),
      subjectIds,
      paper: (e, s) => papers[`${e}:${s}`],
      mark: (e, s) => {
        const m = marks[`${e}:${s}`];
        return typeof m === 'number' ? { marks: m, code: null } : m;
      },
      bands,
      rules,
    });
  const p80 = { maxMarks: 80, passMarks: 27 };

  it('one exam: total ÷ total max, grades on each subject and overall', () => {
    const r = run(
      [{ weight: 100, examIds: ['HY'] }],
      { 'HY:ENG': p80, 'HY:MATH': { maxMarks: 20, passMarks: 7 } },
      { 'HY:ENG': 60, 'HY:MATH': 10 },
    );
    expect(r.cells.map((c) => [c.percent, c.grade, c.marks, c.maxMarks, c.failed])).toEqual([
      [75, 'B1', 60, 80, false],
      [50, 'C2', 10, 20, false],
    ]);
    expect(r).toMatchObject({ percent: 70, grade: 'B2', outcome: 'pass', failedSubjects: 0 });
  });

  it('AB counts 0 and fails; ML / EX are left out; a missing mark is pending', () => {
    const papers = { 'HY:ENG': p80, 'HY:MATH': p80, 'HY:SCI': p80 };
    const ab = run(
      [{ weight: 100, examIds: ['HY'] }],
      papers,
      {
        'HY:ENG': 70,
        'HY:MATH': { marks: null, code: 'AB' },
        'HY:SCI': { marks: null, code: 'ML' },
      },
      ['ENG', 'MATH', 'SCI'],
    );
    expect(ab.cells.map((c) => [c.percent, c.code, c.failed])).toEqual([
      [87.5, null, false],
      [0, 'AB', true],
      [null, 'ML', false],
    ]);
    expect(ab).toMatchObject({ percent: 43.75, failedSubjects: 1, outcome: 'compartment' });
    const missing = run([{ weight: 100, examIds: ['HY'] }], papers, { 'HY:ENG': 70 }, [
      'ENG',
      'MATH',
    ]);
    expect(missing).toMatchObject({ outcome: 'pending', percent: null });
    expect(missing.cells[1]).toMatchObject({ pending: true, percent: null });
  });

  it('pass, compartment up to N failed subjects, fail beyond or below the overall %', () => {
    const papers = Object.fromEntries(['A', 'B', 'C', 'D'].map((s) => [`X:${s}`, p80]));
    const of = (...m: number[]) =>
      run(
        [{ weight: 100, examIds: ['X'] }],
        papers,
        Object.fromEntries(m.map((v, i) => [`X:${'ABCD'[i]}`, v])),
        ['A', 'B', 'C', 'D'],
      );
    expect(of(80, 80, 80, 80).outcome).toBe('pass');
    expect(of(80, 80, 20, 20).outcome).toBe('compartment');
    expect(of(80, 20, 20, 20).outcome).toBe('fail');
    expect(of(27, 27, 27, 27)).toMatchObject({ outcome: 'pass', percent: 33.75 });
    // Every subject passed but the overall % is short.
    const low = run(
      [{ weight: 100, examIds: ['X'] }],
      { 'X:A': { maxMarks: 100, passMarks: 10 }, 'X:B': { maxMarks: 100, passMarks: 10 } },
      { 'X:A': 20, 'X:B': 30 },
      ['A', 'B'],
    );
    expect(low).toMatchObject({ percent: 25, failedSubjects: 0, outcome: 'fail' });
  });

  it('weights: UT 1 10 % + Half-yearly 90 %, pass % weighted the same way', () => {
    const r = run(
      [
        { weight: 10, examIds: ['UT1'] },
        { weight: 90, examIds: ['HY'] },
      ],
      {
        'UT1:ENG': { maxMarks: 20, passMarks: 10 },
        'HY:ENG': { maxMarks: 80, passMarks: 24 },
      },
      { 'UT1:ENG': 20, 'HY:ENG': 40 },
      ['ENG'],
    );
    // 0.1 × 100 + 0.9 × 50 = 55; pass 0.1 × 50 + 0.9 × 30 = 32.
    expect(r.cells[0]).toMatchObject({ percent: 55, passPercent: 32, failed: false, marks: null });
    expect(r).toMatchObject({ percent: 55, outcome: 'pass' });
  });

  it('best of N per subject; ML in a part re-spreads its weight', () => {
    const ut = { maxMarks: 25, passMarks: null };
    const papers = Object.fromEntries(
      ['UT1', 'UT2', 'UT3'].flatMap((e) => ['ENG', 'MATH'].map((s) => [`${e}:${s}`, ut])),
    );
    Object.assign(papers, { 'HY:ENG': p80, 'HY:MATH': p80 });
    const r = run(
      [
        { weight: 20, bestOf: 2, examIds: ['UT1', 'UT2', 'UT3'] },
        { weight: 80, examIds: ['HY'] },
      ],
      papers,
      {
        'UT1:ENG': 25,
        'UT2:ENG': 10,
        'UT3:ENG': 20, // best two: 100 %, 80 % → 90
        'UT1:MATH': 5,
        'UT2:MATH': 25,
        'UT3:MATH': 15, // best two: 100 %, 60 % → 80
        'HY:ENG': 40, // 50 %
        'HY:MATH': { marks: null, code: 'ML' }, // left out: MATH is the unit tests alone
      },
    );
    expect(r.cells.map((c) => c.percent)).toEqual([58, 80]);
    expect(r.cells[1]!.passPercent).toBeNull();
  });
});

describe('sectionRanks (report cards, slice 7)', () => {
  it('ranks by overall %, ties share a rank, students without a % get none', () => {
    const r = sectionRanks([
      { studentId: 'a', percent: 75 },
      { studentId: 'b', percent: 25 },
      { studentId: 'c', percent: 75 },
      { studentId: 'd', percent: null },
      { studentId: 'e', percent: 80.5 },
    ]);
    expect(Object.fromEntries(r)).toEqual({ e: 1, a: 2, c: 2, b: 4 });
    expect(r.has('d')).toBe(false);
  });
});

describe('co-scholastic areas (slice 8)', () => {
  it('starters are valid; grades are unique per area in any case', () => {
    for (const a of COSCH_STARTERS) expect(CoschAreaInputSchema.safeParse(a).success).toBe(true);
    const r = CoschAreaInputSchema.safeParse({
      name: 'Sports',
      grades: [{ grade: 'A' }, { grade: 'a' }],
    });
    expect(r.error?.issues.map((i) => i.message)).toContain('Used twice');
    expect(
      CoschAreaInputSchema.safeParse({ name: 'Sports', grades: [{ grade: 'A' }] }).success,
    ).toBe(false);
  });
});

describe('paper parts (slice 10, §13 (25)–(28))', () => {
  const m = (marks: number) => ({ marks, code: null });
  const c = (code: 'AB' | 'ML' | 'EX') => ({ marks: null, code });
  it('adds parts up; AB counts 0; pending until every part is entered', () => {
    expect(paperFromParts([m(52), m(25.5)])).toEqual({ marks: 77.5, code: null });
    expect(paperFromParts([m(52), c('AB')])).toEqual({ marks: 52, code: null });
    expect(paperFromParts([c('AB'), c('AB')])).toEqual({ marks: null, code: 'AB' });
    expect(paperFromParts([m(52), null])).toBeNull();
    expect(paperFromParts([m(52), { marks: null, code: null }])).toBeNull();
  });

  it('ML / EX on every part leaves the paper out; on some parts it stays pending', () => {
    expect(paperFromParts([c('ML'), c('EX')])).toEqual({ marks: null, code: 'ML' });
    expect(paperFromParts([c('EX'), c('EX')])).toEqual({ marks: null, code: 'EX' });
    expect(paperFromParts([m(40), c('ML')])).toBeNull();
    expect(paperFromParts([c('AB'), c('EX')])).toBeNull();
  });

  it('a paper has no parts or 2–4 adding up to its max, names unique', () => {
    const paper = (parts: object[]) =>
      ExamPaperInputSchema.safeParse({
        subjectId: '0190a0a0-0000-7000-8000-000000000001',
        date: '2027-03-02',
        maxMarks: 100,
        parts,
      });
    expect(paper([]).success).toBe(true);
    expect(
      paper([
        { name: 'Theory', maxMarks: 70 },
        { name: 'Practical', maxMarks: 30 },
      ]).success,
    ).toBe(true);
    const msgs = (parts: object[]) => paper(parts).error?.issues.map((i) => i.message);
    expect(msgs([{ name: 'Theory', maxMarks: 100 }])).toContain('At least 2 parts, or none');
    expect(
      msgs([
        { name: 'Theory', maxMarks: 70 },
        { name: 'Practical', maxMarks: 20 },
      ]),
    ).toContain('The parts add up to 90, not 100');
    expect(
      msgs([
        { name: 'Theory', maxMarks: 50 },
        { name: 'theory', maxMarks: 50 },
      ]),
    ).toContain('Used twice');
  });
});
