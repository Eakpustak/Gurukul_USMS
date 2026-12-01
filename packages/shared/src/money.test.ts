import { describe, expect, it } from 'vitest';
import { formatPaise, paiseToInput, parseRupees } from './schemas/money.js';
import {
  allocateOldestFirst,
  concessionOffPaise,
  FeePaymentInputSchema,
  lateFineFor,
  onlineFeeFor,
  parseSignedRupees,
  OnlineSettingsPutSchema,
  splitInProportion,
  paiseInWords,
  dueLinesFor,
  type DueStudentFacts,
  FeeClassPutSchema,
  FeeConcessionInputSchema,
  formatPercentBp,
  installmentDues,
  parsePercent,
  spreadPeriods,
  studentHeadsAfterConcessions,
  yearlyPaise,
} from './schemas/fees.js';

describe('money (integer paise, ADR-007)', () => {
  it('formats with Indian grouping and drops .00', () => {
    expect(formatPaise(150_000)).toBe('₹1,500');
    expect(formatPaise(150_050)).toBe('₹1,500.50');
    expect(formatPaise(10_000_000)).toBe('₹1,00,000');
    expect(formatPaise(5)).toBe('₹0.05');
    expect(formatPaise(0)).toBe('₹0');
    expect(formatPaise(-2_500)).toBe('−₹25');
  });

  it('parses typed rupees to paise without floats', () => {
    expect(parseRupees('1500')).toBe(150_000);
    expect(parseRupees('₹ 1,500.5')).toBe(150_050);
    expect(parseRupees('0.29')).toBe(29);
    expect(parseRupees('1,00,000.07')).toBe(10_000_007);
    for (const bad of ['', '-5', '1.234', 'abc', '1.', '.5', '1e3'])
      expect(parseRupees(bad), bad).toBeNull();
  });

  it('round-trips through the input text', () => {
    for (const p of [1, 29, 100, 150_050, 99_999_999]) expect(parseRupees(paiseToInput(p))).toBe(p);
    expect(paiseToInput(150_050)).toBe('1500.50');
    expect(paiseToInput(150_000)).toBe('1500');
  });
});

describe('fee structure', () => {
  const heads = [
    { id: 'a', frequency: 'monthly' as const },
    { id: 'b', frequency: 'once' as const },
    { id: 'c', frequency: 'quarterly' as const },
  ];
  it('yearly total multiplies by charges per year', () => {
    expect(
      yearlyPaise(
        [
          { headId: 'a', amountPaise: 150_000 },
          { headId: 'b', amountPaise: 500_000 },
          { headId: 'c', amountPaise: 20_000 },
          { headId: 'gone', amountPaise: 1 },
        ],
        heads,
      ),
    ).toBe(150_000 * 12 + 500_000 + 20_000 * 4);
  });

  it('rejects a head listed twice, fractions and zero', () => {
    const id = '0190a4a0-0000-7000-8000-000000000001';
    expect(
      FeeClassPutSchema.safeParse({
        items: [
          { headId: id, amountPaise: 100 },
          { headId: id, amountPaise: 200 },
        ],
      }).success,
    ).toBe(false);
    expect(FeeClassPutSchema.safeParse({ items: [{ headId: id, amountPaise: 1.5 }] }).success).toBe(
      false,
    );
    expect(FeeClassPutSchema.safeParse({ items: [{ headId: id, amountPaise: 0 }] }).success).toBe(
      false,
    );
  });
});

describe('installment dues (fees slice 2)', () => {
  const heads = [
    { id: 'tuition', frequency: 'monthly' as const },
    { id: 'exam', frequency: 'half_yearly' as const },
    { id: 'admission', frequency: 'once' as const },
  ];
  const items = [
    { headId: 'tuition', amountPaise: 150_050 },
    { headId: 'exam', amountPaise: 75_000 },
    { headId: 'admission', amountPaise: 500_000 },
  ];

  it('multiplies the amount per charge by the charges in each installment; no rounding', () => {
    // Uneven quarters: 3 + 6 + 3 months of tuition; exam in the 2nd and 3rd; admission in the 1st.
    const plan = [
      { headId: 'tuition', installmentId: 'q1', periods: 3 },
      { headId: 'tuition', installmentId: 'q2', periods: 6 },
      { headId: 'tuition', installmentId: 'q3', periods: 3 },
      { headId: 'exam', installmentId: 'q2', periods: 1 },
      { headId: 'exam', installmentId: 'q3', periods: 1 },
      { headId: 'admission', installmentId: 'q1', periods: 1 },
    ];
    const r = installmentDues(items, heads, plan, ['q1', 'q2', 'q3']);
    expect(r.dues).toEqual([
      { installmentId: 'q1', amountPaise: 150_050 * 3 + 500_000 },
      { installmentId: 'q2', amountPaise: 150_050 * 6 + 75_000 },
      { installmentId: 'q3', amountPaise: 150_050 * 3 + 75_000 },
    ]);
    expect(r.unplannedPaise).toBe(0);
    const sum = r.dues.reduce((s, d) => s + d.amountPaise, 0);
    expect(sum).toBe(yearlyPaise(items, heads));
  });

  it('a head whose charges do not add up goes to unplanned as a whole', () => {
    const plan = [
      { headId: 'tuition', installmentId: 'q1', periods: 6 }, // only 6 of 12
      { headId: 'exam', installmentId: 'q1', periods: 2 },
    ];
    const r = installmentDues(items, heads, plan, ['q1']);
    expect(r.dues).toEqual([{ installmentId: 'q1', amountPaise: 150_000 }]);
    expect(r.unplannedPaise).toBe(150_050 * 12 + 500_000);
    expect(r.dues[0]!.amountPaise + r.unplannedPaise).toBe(yearlyPaise(items, heads));
  });

  it('spreads charges evenly in whole charges, earliest first', () => {
    expect(spreadPeriods(12, 12)).toEqual(Array(12).fill(1));
    expect(spreadPeriods(12, 4)).toEqual([3, 3, 3, 3]);
    expect(spreadPeriods(12, 5)).toEqual([3, 3, 2, 2, 2]);
    expect(spreadPeriods(1, 3)).toEqual([1, 0, 0]);
    expect(spreadPeriods(4, 0)).toEqual([]);
  });
});

describe('concessions (fees slice 3, rules in fees.md §13)', () => {
  it('parses percent to basis points: up to 2 decimals, more than 0, at most 100', () => {
    expect(parsePercent('15')).toBe(1500);
    expect(parsePercent('12.5')).toBe(1250);
    expect(parsePercent(' 0.25 %')).toBe(25);
    expect(parsePercent('100')).toBe(10_000);
    for (const bad of ['0', '100.01', '12.345', '-5', 'ten', '', '1e2'])
      expect(parsePercent(bad), bad).toBeNull();
    expect(formatPercentBp(1250)).toBe('12.5%');
    expect(formatPercentBp(1500)).toBe('15%');
    expect(formatPercentBp(25)).toBe('0.25%');
  });

  it('a % is rounded down to the paisa; a flat amount comes off each charge', () => {
    // 12.5 % of ₹1,500.50 = ₹187.5625 → ₹187.56
    expect(concessionOffPaise(150_050, [{ mode: 'percent', value: 1250 }], 'stack')).toBe(18_756);
    // 33.33 % of ₹1 = 33.33 paise → 33 paise
    expect(concessionOffPaise(100, [{ mode: 'percent', value: 3333 }], 'stack')).toBe(33);
    expect(concessionOffPaise(150_000, [{ mode: 'flat', value: 50_000 }], 'stack')).toBe(50_000);
  });

  it('stack: every % on the full amount, then flats, never below ₹0', () => {
    const c = [
      { mode: 'percent' as const, value: 1000 },
      { mode: 'flat' as const, value: 20_000 },
      { mode: 'percent' as const, value: 500 },
    ];
    // 10 % + 5 % of ₹2,000 = ₹300, + ₹200 = ₹500
    expect(concessionOffPaise(200_000, c, 'stack')).toBe(50_000);
    expect(concessionOffPaise(20_000, c, 'stack')).toBe(20_000); // ₹30 + ₹200 > ₹200: capped
  });

  it('biggest: only the largest single concession applies', () => {
    const c = [
      { mode: 'percent' as const, value: 1000 },
      { mode: 'flat' as const, value: 15_000 },
    ];
    expect(concessionOffPaise(200_000, c, 'biggest')).toBe(20_000); // 10 % = ₹200 > ₹150
    expect(concessionOffPaise(100_000, c, 'biggest')).toBe(15_000); // ₹150 > 10 % = ₹100
    expect(concessionOffPaise(10_000, c, 'biggest')).toBe(10_000); // flat capped at the charge
    expect(concessionOffPaise(10_000, [], 'biggest')).toBe(0);
  });

  it('applies concessions only to the heads they name', () => {
    const rows = studentHeadsAfterConcessions(
      [
        { headId: 'tuition', amountPaise: 200_000 },
        { headId: 'bus', amountPaise: 80_000 },
      ],
      [{ mode: 'percent', value: 5000, headIds: ['tuition'] }],
      'stack',
    );
    expect(rows).toEqual([
      { headId: 'tuition', amountPaise: 200_000, offPaise: 100_000, netPaise: 100_000 },
      { headId: 'bus', amountPaise: 80_000, offPaise: 0, netPaise: 80_000 },
    ]);
  });

  it('checks the input: % up to 100, ₹ up to ₹10,00,000, heads once', () => {
    const base = {
      studentId: '0190a4a0-0000-7000-8000-000000000001',
      yearId: '0190a4a0-0000-7000-8000-000000000002',
      kind: 'sibling',
      headIds: ['0190a4a0-0000-7000-8000-000000000003'],
      reason: 'Elder brother in Class 8',
    };
    const ok = (x: object) => FeeConcessionInputSchema.safeParse({ ...base, ...x }).success;
    expect(ok({ mode: 'percent', value: 10_000 })).toBe(true);
    expect(ok({ mode: 'percent', value: 10_001 })).toBe(false);
    expect(ok({ mode: 'flat', value: 100_000_000 })).toBe(true);
    expect(ok({ mode: 'flat', value: 100_000_001 })).toBe(false);
    expect(ok({ mode: 'flat', value: 10.5 })).toBe(false);
    expect(ok({ mode: 'flat', value: 100, headIds: [] })).toBe(false);
    expect(ok({ mode: 'flat', value: 100, headIds: [base.headIds[0], base.headIds[0]] })).toBe(
      false,
    );
    expect(ok({ mode: 'flat', value: 100, reason: 'no' })).toBe(false);
  });
});

describe('dues lines (fees slice 4, rules in fees.md §13)', () => {
  const year = { startDate: '2026-04-01', endDate: '2027-03-31' };
  const installments = [
    { id: 'apr', dueOn: '2026-04-10' },
    { id: 'jul', dueOn: '2026-07-10' },
    { id: 'oct', dueOn: '2026-10-10' },
    { id: 'jan', dueOn: '2027-01-10' },
  ];
  const heads = [
    { id: 'tuition', name: 'Tuition fee', frequency: 'monthly' as const },
    { id: 'admission', name: 'Admission fee', frequency: 'once' as const },
    { id: 'annual', name: 'Annual fee', frequency: 'annual' as const },
  ];
  const items = [
    { headId: 'tuition', amountPaise: 200_000 },
    { headId: 'admission', amountPaise: 500_000 },
    { headId: 'annual', amountPaise: 300_000 },
  ];
  const plan = [
    ...installments.map((i) => ({ headId: 'tuition', installmentId: i.id, periods: 3 })),
    { headId: 'admission', installmentId: 'apr', periods: 1 },
    { headId: 'annual', installmentId: 'apr', periods: 1 },
  ];
  const base = {
    installments,
    year,
    items,
    heads,
    plan,
    concessions: [],
    stacking: 'stack' as const,
  };
  const student = (admittedOn: string, extra: Partial<DueStudentFacts> = {}): DueStudentFacts => ({
    admittedOn,
    leftOn: null,
    left: false,
    ...extra,
  });
  const lines = (r: ReturnType<typeof dueLinesFor>) =>
    'lines' in r ? Object.fromEntries(r.lines.map((l) => [l.headId, l.totalPaise])) : r;

  it('a student admitted this year pays the admission fee where it is planned', () => {
    const r = dueLinesFor({ ...base, installmentId: 'apr', student: student('2026-03-20') });
    expect(lines(r)).toEqual({ tuition: 600_000, admission: 500_000, annual: 300_000 });
  });

  it('an existing student (admitted years ago) is never charged one-time heads', () => {
    const r = dueLinesFor({ ...base, installmentId: 'apr', student: student('2021-06-01') });
    expect(lines(r)).toEqual({ tuition: 600_000, annual: 300_000 });
  });

  it('a mid-year joiner skips earlier installments; the admission fee moves to their first', () => {
    const s = student('2026-09-15');
    expect(dueLinesFor({ ...base, installmentId: 'jul', student: s })).toEqual({
      skip: 'joined_after',
    });
    // Annual fee was planned in April only: skipped (the accountant may add it by hand later).
    expect(lines(dueLinesFor({ ...base, installmentId: 'oct', student: s }))).toEqual({
      tuition: 600_000,
      admission: 500_000,
    });
    expect(lines(dueLinesFor({ ...base, installmentId: 'jan', student: s }))).toEqual({
      tuition: 600_000,
    });
  });

  it('a leaver owes only installments due before the leaving date', () => {
    const s = student('2020-04-01', { left: true, leftOn: '2026-08-01' });
    expect('lines' in dueLinesFor({ ...base, installmentId: 'jul', student: s })).toBe(true);
    expect(dueLinesFor({ ...base, installmentId: 'oct', student: s })).toEqual({ skip: 'left' });
    expect(
      dueLinesFor({
        ...base,
        installmentId: 'apr',
        student: student('2020-04-01', { left: true }),
      }),
    ).toEqual({ skip: 'left' });
  });

  it('takes approved concessions off each charge; a full concession leaves a ₹0 line', () => {
    const r = dueLinesFor({
      ...base,
      installmentId: 'jul',
      student: student('2020-04-01'),
      concessions: [{ mode: 'percent', value: 10_000, headIds: ['tuition'] }],
    });
    expect('lines' in r && r.lines[0]).toMatchObject({
      headId: 'tuition',
      periods: 3,
      amountPaise: 200_000,
      offPaise: 200_000,
      totalPaise: 0,
    });
  });

  it('nothing planned in the installment for the class → nothing due', () => {
    const r = dueLinesFor({
      ...base,
      installmentId: 'jul',
      student: student('2020-04-01'),
      items: [{ headId: 'annual', amountPaise: 300_000 }],
    });
    expect(r).toEqual({ skip: 'nothing_due' });
  });
});

describe('collection helpers (fees slice 5)', () => {
  it('writes amounts in Indian words for receipts', () => {
    expect(paiseInWords(150_050)).toBe('Rupees One Thousand Five Hundred and Fifty Paise Only');
    expect(paiseInWords(12_505_000)).toBe('Rupees One Lakh Twenty Five Thousand Fifty Only');
    expect(paiseInWords(1_234_567_800)).toBe(
      'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only',
    );
    expect(paiseInWords(5)).toBe('Rupees Zero and Five Paise Only');
    expect(paiseInWords(100_000_000)).toBe('Rupees Ten Lakh Only');
  });

  it('allocates oldest dues first; what is left is advance credit', () => {
    const due = [
      { dueId: 'apr', outstandingPaise: 500_000 },
      { dueId: 'jul', outstandingPaise: 0 },
      { dueId: 'oct', outstandingPaise: 300_000 },
    ];
    expect(allocateOldestFirst(600_000, due)).toEqual({
      allocations: [
        { dueId: 'apr', amountPaise: 500_000 },
        { dueId: 'oct', amountPaise: 100_000 },
      ],
      leftPaise: 0,
    });
    expect(allocateOldestFirst(1_000_000, due).leftPaise).toBe(200_000);
    expect(allocateOldestFirst(100, []).leftPaise).toBe(100);
  });

  it('cheques need the number and bank; transfers need a reference', () => {
    const base = {
      studentId: '0190a4a0-0000-7000-8000-000000000001',
      yearId: '0190a4a0-0000-7000-8000-000000000002',
      amountPaise: 100_000,
      idempotencyKey: '0190a4a0-0000-7000-8000-000000000003',
    };
    const ok = (x: object) => FeePaymentInputSchema.safeParse({ ...base, ...x }).success;
    expect(ok({ mode: 'cash' })).toBe(true);
    expect(ok({ mode: 'cheque', reference: '123456' })).toBe(false);
    expect(ok({ mode: 'cheque', reference: '123456', bankName: 'SBI' })).toBe(true);
    expect(ok({ mode: 'bank_transfer' })).toBe(false);
    expect(ok({ mode: 'cash', amountPaise: 0 })).toBe(false);
    expect(ok({ mode: 'cash', amountPaise: 10.5 })).toBe(false);
  });
});

describe('late fine (fees slice 7)', () => {
  const r = (kind: 'per_day' | 'once' | 'per_month', capPaise: number | null = null) => ({
    kind,
    amountPaise: 1_000,
    graceDays: 5,
    capPaise,
  });

  it('nothing within the grace days', () => {
    expect(lateFineFor(r('per_day'), '2026-04-10', '2026-04-15')).toEqual({
      daysLate: 0,
      paise: 0,
    });
    expect(lateFineFor(r('once'), '2026-04-10', '2026-04-01')).toEqual({ daysLate: 0, paise: 0 });
  });

  it('per day counts days after the grace period; capped', () => {
    expect(lateFineFor(r('per_day'), '2026-04-10', '2026-04-16')).toEqual({
      daysLate: 1,
      paise: 1_000,
    });
    expect(lateFineFor(r('per_day'), '2026-04-10', '2026-04-25').paise).toBe(10_000);
    expect(lateFineFor(r('per_day', 5_000), '2026-04-10', '2026-04-25').paise).toBe(5_000);
  });

  it('once is one amount whenever late', () => {
    expect(lateFineFor(r('once'), '2026-04-10', '2026-09-01')).toMatchObject({ paise: 1_000 });
  });

  it('per month counts each month started after the grace period', () => {
    // Grace ends 15 Apr: 16 Apr–15 May is month 1, 16 May starts month 2.
    expect(lateFineFor(r('per_month'), '2026-04-10', '2026-04-16').paise).toBe(1_000);
    expect(lateFineFor(r('per_month'), '2026-04-10', '2026-05-15').paise).toBe(1_000);
    expect(lateFineFor(r('per_month'), '2026-04-10', '2026-05-16').paise).toBe(2_000);
    expect(lateFineFor(r('per_month', 2_500), '2026-04-10', '2026-09-01').paise).toBe(2_500);
    // Month ends clamp: grace ends 31 Jan → month 1 runs to 28 Feb.
    const jan = { kind: 'per_month' as const, amountPaise: 100, graceDays: 0, capPaise: null };
    expect(lateFineFor(jan, '2027-01-31', '2027-02-28').paise).toBe(100);
    expect(lateFineFor(jan, '2027-01-31', '2027-03-01').paise).toBe(200);
  });
});

describe('reports (fees slice 9)', () => {
  it('splits a payment over heads in proportion; leftover paise to the largest', () => {
    expect(splitInProportion(100_000, [200_000, 50_000, 50_000])).toEqual([66_668, 16_666, 16_666]);
    expect(splitInProportion(1, [1, 1])).toEqual([1, 0]);
    expect(splitInProportion(300, [100, 200])).toEqual([100, 200]);
    for (const [a, w] of [
      [999_999, [3, 7, 11]],
      [17, [5, 5, 5, 5]],
    ] as const)
      expect(splitInProportion(a, w).reduce((t, x) => t + x, 0)).toBe(a);
    expect(splitInProportion(500, [0, 0])).toEqual([500, 0]);
  });
});

describe('online payments (fees slice 11)', () => {
  it('convenience fee: none, flat, or % rounded down to the paisa', () => {
    expect(onlineFeeFor(null, 1_200_000)).toBe(0);
    expect(onlineFeeFor({ kind: 'flat', amountPaise: 1_000 }, 1_200_000)).toBe(1_000);
    // 1.5 % of ₹12,000 = ₹180
    expect(onlineFeeFor({ kind: 'percent', basisPoints: 150 }, 1_200_000)).toBe(18_000);
    // 1.99 % of ₹1,234.56 = 2,456.7744 paise → 2,456
    expect(onlineFeeFor({ kind: 'percent', basisPoints: 199 }, 123_456)).toBe(2_456);
    expect(onlineFeeFor({ kind: 'flat', amountPaise: 1_000 }, 0)).toBe(0);
  });

  it('the counter never records an online payment', () => {
    const base = {
      studentId: '01900000-0000-7000-8000-000000000001',
      yearId: '01900000-0000-7000-8000-000000000002',
      amountPaise: 100,
      idempotencyKey: '01900000-0000-7000-8000-000000000003',
    };
    expect(FeePaymentInputSchema.safeParse({ ...base, mode: 'online' }).success).toBe(false);
    expect(FeePaymentInputSchema.safeParse({ ...base, mode: 'upi' }).success).toBe(true);
  });

  it('gateway settings: a Razorpay key id; blank secrets keep the saved ones', () => {
    const ok = OnlineSettingsPutSchema.parse({
      provider: 'razorpay',
      keyId: 'rzp_test_Abc123',
      keySecret: '  ',
      onlineFee: { kind: 'percent', basisPoints: 120 },
    });
    expect(ok.keySecret).toBeNull();
    expect(ok.webhookSecret).toBeUndefined();
    expect(
      OnlineSettingsPutSchema.safeParse({ provider: 'razorpay', keyId: 'abc', onlineFee: null })
        .success,
    ).toBe(false);
    expect(
      OnlineSettingsPutSchema.safeParse({
        provider: 'razorpay',
        keyId: 'rzp_live_X',
        onlineFee: { kind: 'percent', basisPoints: 600 },
      }).success,
    ).toBe(false);
  });
});

describe('opening balances (fees slice 16)', () => {
  it('reads signed rupee amounts into paise', () => {
    expect(parseSignedRupees('4500')).toBe(450_000);
    expect(parseSignedRupees('4,500.5')).toBe(450_050);
    expect(parseSignedRupees('₹ 12.25')).toBe(1_225);
    expect(parseSignedRupees('-1200')).toBe(-120_000);
    expect(parseSignedRupees('− 0.50')).toBe(-50);
    for (const bad of ['', '0', '-0', 'abc', '12.345', '1e3', '10000001'])
      expect(parseSignedRupees(bad)).toBeNull();
  });
});
