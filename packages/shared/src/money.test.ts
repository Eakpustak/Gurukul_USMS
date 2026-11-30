import { describe, expect, it } from 'vitest';
import { formatPaise, paiseToInput, parseRupees } from './schemas/money.js';
import { FeeClassPutSchema, installmentDues, spreadPeriods, yearlyPaise } from './schemas/fees.js';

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
