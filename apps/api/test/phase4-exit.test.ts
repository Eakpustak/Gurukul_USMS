import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRADE_PRESETS, todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';
import { pdfPages, pdfText } from './pdf-text.js';

/**
 * Phase 4 exit check (docs/PHASES.md): one class's term results entered, approved, published and
 * printed as PDFs, through the same endpoints the teachers, the principal and the parent app use.
 *
 * Class 8-A, 10 children, four subjects each with its own teacher. Term 1 = Unit Test 1 (out of
 * 20, weight 20 %) + Half-yearly (out of 80, weight 80 %), so a subject's Term 1 % is simply its
 * UT marks + HY marks, and its pass % is 7 + 27 = 34. Science in the Half-yearly is split into
 * Theory 56 + Practical 24. One child was absent (AB) for a unit test paper, one on medical leave
 * (ML) for another, which re-spreads that subject over the Half-yearly alone.
 *
 * Every subject teacher enters and submits their sheets, the class teacher checks (sending one
 * back with a wrong mark), the principal locks; the result sheet must match a hand calculation;
 * the class teacher writes remarks and co-scholastic grades; the principal publishes; the office
 * and the class teacher print the section's report cards and a parent downloads their child's.
 */
let t: TestApp;
const tok = {} as Record<
  'admin' | 'office' | 'principal' | 'kavya' | 'meena' | 'ravi' | 'sunil' | 'parent',
  string
>;
let yearId: string;
let class8: string;
let secA: string;
let resultId: string;
/** Audit entries from earlier test files share the log; count only this file's. */
const startedAt = new Date();
const sub = {} as Record<Subj, string>;
const exam = {} as Record<Ex, string>;
const paper = {} as Record<`${Ex}:${Subj}`, string>;
const kids = {} as Record<string, string>;
const PARENT_PHONE = '9876511001';

type Subj = 'ENG' | 'MATH' | 'SCI' | 'SST';
type Ex = 'UT1' | 'HY';
type Mark = number | 'AB' | 'ML';
/** HY Science is [theory, practical]. */
type Row = {
  ut: Record<Subj, Mark>;
  hy: Record<Exclude<Subj, 'SCI'>, Mark> & { SCI: [number, number] };
};
const SUBJECTS: Subj[] = ['ENG', 'MATH', 'SCI', 'SST'];

const r = (ut: [Mark, Mark, Mark, Mark], hy: [Mark, Mark, [number, number], Mark]): Row => ({
  ut: { ENG: ut[0], MATH: ut[1], SCI: ut[2], SST: ut[3] },
  hy: { ENG: hy[0], MATH: hy[1], SCI: hy[2], SST: hy[3] },
});
/** The class's marks: UT out of 20 · HY out of 80 (Science 56 + 24). */
const MARKS: Record<string, Row> = {
  Aarav: r([18, 19, 17, 16], [70, 75, [50, 22], 64]),
  Bina: r([15, 12, 14, 15], [60, 48, [40, 20], 58]),
  Chirag: r([10, 5, 12, 11], [30, 20, [30, 15], 35]),
  Diya: r(['AB', 16, 15, 14], [66, 62, [45, 20], 60]),
  Eshan: r([13, 'ML', 13, 12], [55, 60, [42, 18], 50]),
  Farah: r([5, 4, 6, 7], [20, 18, [15, 8], 22]),
  Gopal: r([20, 20, 19, 18], [78, 80, [55, 24], 76]),
  Hema: r([12, 11, 10, 9], [45, 40, [35, 16], 33]),
  Ishaan: r([9, 8, 7, 10], [30, 22, [18, 8], 40]),
  Jaya: r([17, 18, 16, 15], [70, 70, [52, 20], 62]),
};
const NAMES = Object.keys(MARKS);

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res;
};
const setFlag = async (key: string, enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const sheetUrl = (e: Ex, s: Subj) => `/exams/papers/${paper[`${e}:${s}`]}/sections/${secA}/marks`;
const statusUrl = (e: Ex, s: Subj) => `/exams/papers/${paper[`${e}:${s}`]}/sections/${secA}/status`;
const resultSheet = async (token = tok.office) =>
  (await ok(api('GET', `/exams/results/${resultId}/sheet?sectionId=${secA}`, token))).json();
const TEACHER: Record<Subj, keyof typeof tok> = {
  ENG: 'kavya',
  MATH: 'meena',
  SCI: 'ravi',
  SST: 'sunil',
};

/** One sheet's rows as the grid sends them (a column pasted from Excel). */
function rows(e: Ex, s: Subj, only?: string[]) {
  return (only ?? NAMES).map((name) => {
    const m = e === 'UT1' ? MARKS[name]!.ut[s] : MARKS[name]!.hy[s];
    if (Array.isArray(m))
      return {
        studentId: kids[name]!,
        marks: null,
        code: null,
        parts: m.map((marks, part) => ({ part, marks, code: null })),
      };
    return {
      studentId: kids[name]!,
      marks: typeof m === 'number' ? m : null,
      code: typeof m === 'number' ? null : m,
    };
  });
}

/**
 * The hand calculation, written out without the app's code: a subject's % is its unit test % ×
 * 20 % + its half-yearly % × 80 % (AB = 0; ML leaves the unit test out, so the half-yearly counts
 * 100 %), rounded to 2 decimals; it fails below its pass % (7/20 and 27/80 weighted the same
 * way). Overall % weighs each subject by its weighted max marks (68, or 80 without the unit
 * test). Pass: no failed subject and overall ≥ 33; up to 2 failed: compartment.
 */
function expected(name: string) {
  const round2 = (n: number) => Math.round(n * 100 + 1e-9) / 100;
  const band = (p: number) => GRADE_PRESETS[0]!.bands.find((b) => p >= b.minPercent)!.grade;
  const subjects = SUBJECTS.map((s) => {
    const ut = MARKS[name]!.ut[s];
    const hyRaw = MARKS[name]!.hy[s];
    const hy = Array.isArray(hyRaw) ? hyRaw[0] + hyRaw[1] : (hyRaw as number);
    const parts: Array<{ w: number; pct: number; pass: number; max: number }> = [
      { w: 80, pct: (hy / 80) * 100, pass: (27 / 80) * 100, max: 80 },
    ];
    if (ut !== 'ML')
      parts.push({ w: 20, pct: ((ut === 'AB' ? 0 : ut) / 20) * 100, pass: 35, max: 20 });
    const W = parts.reduce((n, p) => n + p.w, 0);
    const pct = round2(parts.reduce((n, p) => n + p.w * p.pct, 0) / W);
    const pass = round2(parts.reduce((n, p) => n + p.w * p.pass, 0) / W);
    return { pct, failed: pct < pass, max: parts.reduce((n, p) => n + p.w * p.max, 0) / W };
  });
  const percent = round2(
    subjects.reduce((n, s) => n + s.pct * s.max, 0) / subjects.reduce((n, s) => n + s.max, 0),
  );
  const failed = subjects.filter((s) => s.failed).length;
  const outcome = percent < 33 ? 'fail' : !failed ? 'pass' : failed <= 2 ? 'compartment' : 'fail';
  return { subjects: subjects.map((s) => s.pct), percent, grade: band(percent), failed, outcome };
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance', 'exams'])
    await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  tok.admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  tok.office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  tok.principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const users = {
    kavya: await createUser(t.db, 'class_teacher'),
    meena: await createUser(t.db, 'teacher'),
    ravi: await createUser(t.db, 'teacher'),
    sunil: await createUser(t.db, 'teacher'),
  };
  for (const [k, u] of Object.entries(users))
    tok[k as keyof typeof users] = (await login(t.app, u.email)).token;

  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  const year = await ok(
    api('POST', '/academic-years', tok.admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(TODAY, 300),
      makeCurrent: true,
    }),
    201,
  );
  yearId = year.json().id;
  // Papers are dated from today: no closed days, whatever the weekday.
  await api('PUT', `/academic-years/${yearId}/week`, tok.admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', tok.admin, {
    classes: [{ name: '8', sections: ['A'] }],
  });
  const c = (await api('GET', '/academics/classes', tok.admin)).json().data[0];
  class8 = c.id;
  secA = c.sections[0].id;
  for (const [code, name] of [
    ['ENG', 'English'],
    ['MATH', 'Mathematics'],
    ['SCI', 'Science'],
    ['SST', 'Social Science'],
  ] as const)
    sub[code] = (await api('POST', '/academics/subjects', tok.admin, { code, name })).json().id;
  await ok(
    api('PUT', `/academics/classes/${class8}/subjects`, tok.admin, {
      subjects: SUBJECTS.map((s) => ({ subjectId: sub[s] })),
    }),
  );

  // Staff: Kavya is 8-A's class teacher and teaches English; the others teach one subject each.
  for (const [k, first] of [
    ['kavya', 'Kavya'],
    ['meena', 'Meena'],
    ['ravi', 'Ravi'],
    ['sunil', 'Sunil'],
  ] as const) {
    const s = (
      await ok(
        api('POST', '/staff', tok.admin, {
          firstName: first,
          gender: 'female',
          designation: 'TGT',
        }),
        201,
      )
    ).json();
    await t.db.staff.update({ where: { id: s.id }, data: { userId: users[k].id } });
    const subject = (Object.keys(TEACHER) as Subj[]).find((x) => TEACHER[x] === k)!;
    await ok(
      api('PUT', `/staff/${s.id}/subjects`, tok.admin, {
        assignments: [{ sectionId: secA, subjectId: sub[subject] }],
      }),
    );
    if (k === 'kavya')
      await ok(api('PUT', `/staff/${s.id}/class-teacher`, tok.admin, { sectionIds: [secA] }));
  }

  for (const [i, name] of NAMES.entries()) {
    const res = await ok(
      api('POST', '/students', tok.admin, {
        student: { firstName: name, gender: i % 2 ? 'female' : 'male', dob: '2013-04-01' },
        guardians: [
          {
            name: `Parent of ${name}`,
            phone: i === 0 ? PARENT_PHONE : `98765110${String(10 + i)}`,
            relation: 'mother',
          },
        ],
        enrollment: { sectionId: secA, rollNo: i + 1 },
      }),
      201,
    );
    kids[name] = res.json().id;
    if (i === 0)
      await ok(api('POST', `/students/guardians/${res.json().guardians[0].id}/access`, tok.admin));
  }

  // The school's grading, co-scholastic areas and report card, as set up on Exams → Grading.
  await ok(
    api('POST', '/exams/grade-scales', tok.office, {
      name: GRADE_PRESETS[0]!.name,
      bands: GRADE_PRESETS[0]!.bands,
    }),
    201,
  );
  const areas = (await ok(api('POST', '/exams/co-scholastic/starters', tok.office))).json().data;
  for (const a of areas as Array<{ id: string; name: string; grades: object[] }>)
    await ok(
      api('PUT', `/exams/co-scholastic/${a.id}`, tok.office, {
        name: a.name,
        grades: a.grades,
        classNames: ['8'],
      }),
    );
  await ok(
    api('PUT', '/exams/report-cards/settings', tok.principal, {
      showAttendance: true,
      showRemarks: true,
      showRank: true,
      signature: 'lines',
    }),
  );

  // Exams and date sheets; Half-yearly Science in two parts.
  for (const [key, name, kind, from, max, pass] of [
    ['UT1', 'Unit Test 1', 'unit_test', -40, 20, 7],
    ['HY', 'Half-yearly', 'term', -15, 80, 27],
  ] as const) {
    exam[key] = (
      await ok(
        api('POST', '/exams', tok.office, {
          yearId,
          name,
          kind,
          startsOn: addDays(TODAY, from),
          endsOn: addDays(TODAY, from + 5),
        }),
        201,
      )
    ).json().id;
    const ds = await ok(
      api('PUT', `/exams/${exam[key]}/classes/${class8}/papers`, tok.office, {
        papers: SUBJECTS.map((s, i) => ({
          subjectId: sub[s],
          date: addDays(TODAY, from + i),
          maxMarks: max,
          passMarks: pass,
          ...(key === 'HY' && s === 'SCI'
            ? {
                parts: [
                  { name: 'Theory', maxMarks: 56 },
                  { name: 'Practical', maxMarks: 24 },
                ],
              }
            : {}),
        })),
      }),
    );
    for (const p of ds.json().papers as Array<{ id: string; subjectId: string }>)
      paper[`${key}:${SUBJECTS.find((s) => sub[s] === p.subjectId)!}`] = p.id;
  }
  resultId = (
    await ok(
      api('POST', '/exams/results', tok.office, {
        yearId,
        name: 'Term 1',
        parts: [
          { examIds: [exam.UT1], weight: 20 },
          { examIds: [exam.HY], weight: 80 },
        ],
      }),
      201,
    )
  ).json().id;

  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const v = await ok(api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code }));
  tok.parent = v.json().accessToken;
});

afterAll(async () => {
  await setFlag('exams.parent_results', false);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  await t.close();
});

describe('Phase 4 exit: Class 8-A Term 1, entered → approved → published → printed', () => {
  it('each subject teacher sees only their own sheets', async () => {
    for (const s of SUBJECTS) {
      const res = await ok(api('GET', `/exams/${exam.HY}/mark-sheets`, tok[TEACHER[s]]));
      const codes = (res.json().data as Array<{ subject: { code: string } }>).map(
        (x) => x.subject.code,
      );
      // The class teacher may enter every subject of her section.
      expect(codes.sort()).toEqual(s === 'ENG' ? [...SUBJECTS].sort() : [s]);
    }
  });

  it('teachers enter both exams (Science in parts) and submit; a gap blocks submitting', async () => {
    for (const e of ['UT1', 'HY'] as const)
      for (const s of SUBJECTS) {
        const who = tok[TEACHER[s]];
        // Maths HY: Chirag's 20 typed as 2 by mistake; Ishaan forgotten at first.
        if (e === 'HY' && s === 'MATH') {
          const typed = rows(
            e,
            s,
            NAMES.filter((n) => n !== 'Ishaan'),
          ).map((x) => (x.studentId === kids.Chirag ? { ...x, marks: 2 } : x));
          await ok(api('PUT', sheetUrl(e, s), who, { marks: typed }));
          const early = await api('POST', statusUrl(e, s), who, { action: 'submit' });
          expect(early.statusCode).toBe(409);
          expect(early.json().detail).toMatch(/1/);
          await ok(api('PUT', sheetUrl(e, s), who, { marks: rows(e, s, ['Ishaan']) }));
        } else await ok(api('PUT', sheetUrl(e, s), who, { marks: rows(e, s) }));
        const sent = await ok(api('POST', statusUrl(e, s), who, { action: 'submit' }));
        expect(sent.json()).toMatchObject({ sheet: { status: 'submitted' }, canEdit: false });
      }
    // Science HY: the paper's mark is the parts added up.
    const sci = (await ok(api('GET', sheetUrl('HY', 'SCI'), tok.ravi))).json();
    const gopal = sci.rows.find((x: { studentId: string }) => x.studentId === kids.Gopal);
    expect(gopal).toMatchObject({ marks: 79 });
    expect((await resultSheet()).sheets).toEqual({ total: 8, locked: 0 });
  });

  it('the class teacher sends the wrong Maths sheet back; the teacher fixes and resubmits', async () => {
    const back = await ok(
      api('POST', statusUrl('HY', 'MATH'), tok.kavya, {
        action: 'return',
        reason: "Chirag's paper is 20, not 2",
      }),
    );
    expect(back.json()).toMatchObject({
      sheet: { status: 'draft' },
      note: expect.stringMatching(/Chirag/),
    });
    await ok(
      api('PUT', sheetUrl('HY', 'MATH'), tok.meena, { marks: rows('HY', 'MATH', ['Chirag']) }),
    );
    await ok(api('POST', statusUrl('HY', 'MATH'), tok.meena, { action: 'submit' }));
  });

  it('the class teacher checks every sheet, the principal locks them; nobody can change them', async () => {
    for (const e of ['UT1', 'HY'] as const)
      for (const s of SUBJECTS) {
        // A subject teacher can't check their own sheet; the office can't lock.
        expect(
          (await api('POST', statusUrl(e, s), tok.meena, { action: 'check' })).statusCode,
        ).toBe(403);
        await ok(api('POST', statusUrl(e, s), tok.kavya, { action: 'check' }));
        expect(
          (await api('POST', statusUrl(e, s), tok.office, { action: 'lock' })).statusCode,
        ).toBe(403);
        const locked = await ok(api('POST', statusUrl(e, s), tok.principal, { action: 'lock' }));
        expect(locked.json()).toMatchObject({
          sheet: { status: 'locked' },
          submitted: { by: expect.any(String) },
          checked: { by: expect.any(String) },
          locked: { by: expect.any(String) },
        });
      }
    const late = await api('PUT', sheetUrl('HY', 'ENG'), tok.kavya, {
      marks: [{ studentId: kids.Aarav!, marks: 71, code: null }],
    });
    expect(late.statusCode).toBe(409);
    expect((await resultSheet()).sheets).toEqual({ total: 8, locked: 8 });
  });

  it('the result sheet matches the hand calculation for every child', async () => {
    const s = await resultSheet(tok.kavya);
    expect(s).toMatchObject({
      section: { classLabel: 'Class 8', sectionName: 'A' },
      subjects: SUBJECTS.map((code) => ({ code })),
      scale: { name: GRADE_PRESETS[0]!.name },
      rules: { overallPassPercent: 33, compartmentMaxPapers: 2 },
      singleExam: false,
    });
    expect(s.rows).toHaveLength(10);
    for (const row of s.rows as Array<{
      name: string;
      cells: Array<{ percent: number }>;
      percent: number;
      grade: string;
      failedSubjects: number;
      outcome: string;
    }>) {
      const name = row.name.split(' ')[0]!;
      const want = expected(name);
      expect({ ...row, name, cells: row.cells.map((c) => c.percent) }).toMatchObject({
        name,
        cells: want.subjects,
        percent: want.percent,
        grade: want.grade,
        failedSubjects: want.failed,
        outcome: want.outcome,
      });
    }
    // Spot checks worked by hand: UT + HY per subject.
    const by = Object.fromEntries(
      (s.rows as Array<{ name: string }>).map((x) => [x.name.split(' ')[0], x]),
    );
    expect(by.Aarav).toMatchObject({ percent: 87.75, grade: 'A2', outcome: 'pass' });
    expect(by.Diya).toMatchObject({ percent: 74.5, outcome: 'pass' }); // AB in UT English = 0
    expect(by.Eshan).toMatchObject({ percent: 69.73, grade: 'B2', outcome: 'pass' }); // ML
    expect(by.Chirag).toMatchObject({ percent: 42, failedSubjects: 1, outcome: 'compartment' });
    expect(by.Ishaan).toMatchObject({ percent: 38, failedSubjects: 2, outcome: 'compartment' });
    expect(by.Farah).toMatchObject({ percent: 26.25, failedSubjects: 4, outcome: 'fail' });
    expect(by.Gopal).toMatchObject({ percent: 97.5, grade: 'A1', outcome: 'pass' });
  });

  it('the class teacher writes remarks and co-scholastic grades for the whole section', async () => {
    await ok(
      api('PUT', `/exams/results/${resultId}/sections/${secA}/remarks`, tok.kavya, {
        remarks: NAMES.map((n) => ({ studentId: kids[n]!, remark: `${n} works steadily.` })),
      }),
    );
    const cosch = (
      await ok(api('GET', `/exams/results/${resultId}/sections/${secA}/co-scholastic`, tok.kavya))
    ).json();
    expect(cosch.areas).toHaveLength(4);
    const grades = NAMES.flatMap((n, i) =>
      (cosch.areas as Array<{ id: string }>).map((a) => ({
        studentId: kids[n]!,
        areaId: a.id,
        grade: ['A', 'B', 'C'][i % 3]!,
      })),
    );
    const put = await ok(
      api('PUT', `/exams/results/${resultId}/sections/${secA}/co-scholastic`, tok.kavya, {
        grades,
      }),
    );
    expect(
      (put.json().rows as Array<{ grades: object }>).every(
        (x) => Object.keys(x.grades).length === 4,
      ),
    ).toBe(true);
  });

  it('the principal publishes; the parent is told and sees the result; it is frozen', async () => {
    await setFlag('exams.parent_results', true);
    const told = () => t.db.notification.count({ where: { type: 'exams.result.published' } });
    const before = await told();
    const publishUrl = `/exams/results/${resultId}/classes/${class8}/publish`;
    expect((await api('POST', publishUrl, tok.office, { action: 'publish' })).statusCode).toBe(403);
    await ok(api('POST', publishUrl, tok.principal, { action: 'publish' }));
    expect(await told()).toBe(before + 1);
    expect((await resultSheet()).publication).toMatchObject({ status: 'published' });

    const child = (
      await ok(api('GET', `/exams/children/${kids.Aarav}/results`, tok.parent))
    ).json();
    expect(child.results).toHaveLength(1);
    expect(child.results[0]).toMatchObject({
      name: 'Term 1',
      classLabel: 'Class 8',
      percent: 87.75,
      grade: 'A2',
      outcome: 'pass',
    });
    // Published: no new remarks, no unlocking, no changing the result.
    expect(
      (
        await api('PUT', `/exams/results/${resultId}/sections/${secA}/remarks`, tok.kavya, {
          remarks: [{ studentId: kids.Aarav!, remark: 'Changed' }],
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await api('POST', statusUrl('HY', 'ENG'), tok.principal, {
          action: 'unlock',
          reason: 'Recount',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('the office prints the section’s report cards: a page each, every figure on it', async () => {
    const res = await ok(
      api('GET', `/exams/results/${resultId}/sections/${secA}/report-cards.pdf`, tok.office),
    );
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    const pdf = res.rawPayload;
    expect(pdfPages(pdf)).toBe(10);
    const text = pdfText(pdf);
    for (const n of NAMES) {
      expect(text).toContain(n);
      expect(text).toContain(`${n} works steadily.`);
    }
    for (const want of [
      'REPORT CARD',
      'Term 1',
      'Co-scholastic areas',
      'Rank in section',
      '1 of 10',
      '10 of 10',
      '87.75 %',
      '69.73 %',
      '26.25 %',
      'Compartment',
      'Fail',
    ])
      expect(text).toContain(want);

    // The class teacher prints her own section; one child's card is one page.
    const one = await ok(
      api(
        'GET',
        `/exams/results/${resultId}/sections/${secA}/report-cards.pdf?studentId=${kids.Eshan}`,
        tok.kavya,
      ),
    );
    expect(pdfPages(one.rawPayload)).toBe(1);
    const eshan = pdfText(one.rawPayload);
    expect(eshan).toContain('Eshan');
    expect(eshan).toContain('69.73 %');
    expect(eshan).toContain('75 %'); // Maths on the Half-yearly alone (ML in the unit test)
    expect(eshan).toContain('6 of 10');
    expect(eshan).not.toContain('Gopal');
    // A subject teacher who isn't the class teacher can't print the section.
    expect(
      (await api('GET', `/exams/results/${resultId}/sections/${secA}/report-cards.pdf`, tok.meena))
        .statusCode,
    ).toBe(403);
  });

  it('the parent downloads their child’s report card', async () => {
    const res = await ok(
      api('GET', `/exams/children/${kids.Aarav}/results/${resultId}/report-card.pdf`, tok.parent),
    );
    expect(pdfPages(res.rawPayload)).toBe(1);
    const text = pdfText(res.rawPayload);
    expect(text).toContain('Aarav');
    expect(text).toContain('87.75 %');
    expect(text).toContain('2 of 10');
    expect(text).not.toContain('Bina');
    expect(
      (
        await api(
          'GET',
          `/exams/children/${kids.Bina}/results/${resultId}/report-card.pdf`,
          tok.parent,
        )
      ).statusCode,
    ).toBe(404);
  });

  it('every step is on the audit trail, in order', async () => {
    const count = (action: string) =>
      t.db.auditLog.count({ where: { action, at: { gte: startedAt } } });
    expect(await count('exams.sheet.submit')).toBe(9);
    expect(await count('exams.sheet.return')).toBe(1);
    expect(await count('exams.sheet.check')).toBe(8);
    expect(await count('exams.sheet.lock')).toBe(8);
    expect(await count('exams.result.publish')).toBe(1);
    expect(await count('exams.remarks.update')).toBe(1);
    const steps = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'exams.' }, at: { gte: startedAt } },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
      select: { action: true },
    });
    const at = (a: string) => steps.findIndex((x) => x.action === a);
    expect(at('exams.sheet.return')).toBeGreaterThan(at('exams.sheet.submit'));
    expect(at('exams.sheet.lock')).toBeGreaterThan(at('exams.sheet.check'));
    expect(at('exams.result.publish')).toBeGreaterThan(
      steps.map((x) => x.action).lastIndexOf('exams.sheet.lock'),
    );
  });
});
