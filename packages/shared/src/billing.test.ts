import { describe, expect, it } from 'vitest';
import {
  financialYear,
  invoiceAmounts,
  lastCountDate,
  monthLabel,
  rupeesInWords,
  usageInvoiceAmounts,
} from './schemas/billing.js';

describe('invoice amounts', () => {
  const lines = [
    { name: 'Starter', kind: 'package' as const, unitPaise: 120_00 },
    { name: 'Fees', kind: 'addon' as const, unitPaise: 40_50 },
  ];
  it('same state: CGST + SGST half the rate each, total rounded to the rupee', () => {
    const a = invoiceAmounts(lines, 437, 1800, 'intra');
    expect(a.items.map((i) => i.amountPaise)).toEqual([52_440_00, 17_698_50]);
    expect(a.taxablePaise).toBe(70_138_50);
    // 9 % of 70,138.50 = 6,312.465 → 6,312.47 each.
    expect(a.cgstPaise).toBe(6_312_47);
    expect(a.sgstPaise).toBe(6_312_47);
    expect(a.igstPaise).toBe(0);
    // 82,763.44 → 82,763.00, round-off −0.44.
    expect(a.totalPaise).toBe(82_763_00);
    expect(a.roundOffPaise).toBe(-44);
  });
  it('other state: IGST at the full rate; zero students make a ₹0 invoice', () => {
    const a = invoiceAmounts(lines, 437, 1800, 'inter');
    expect(a.igstPaise).toBe(12_624_93);
    expect(a.cgstPaise + a.sgstPaise).toBe(0);
    expect(a.totalPaise).toBe(82_763_00);
    expect(invoiceAmounts(lines, 0, 1800, 'inter').totalPaise).toBe(0);
  });
});

describe('messaging usage invoice amounts', () => {
  it('quantity × price per line, then GST and rounding as on yearly invoices', () => {
    const a = usageInvoiceAmounts(
      [
        { name: 'SMS', kind: 'sms', quantity: 1234, unitPaise: 23 },
        { name: 'Email', kind: 'email', quantity: 7, unitPaise: 5 },
      ],
      1800,
      'inter',
    );
    expect(a.items.map((i) => i.amountPaise)).toEqual([283_82, 35]);
    expect(a.taxablePaise).toBe(284_17);
    expect(a.igstPaise).toBe(51_15); // 51.1506 → 51.15
    expect(a.cgstPaise + a.sgstPaise).toBe(0);
    expect(a.totalPaise).toBe(335_00);
    expect(a.roundOffPaise).toBe(335_00 - (284_17 + 51_15));
  });
  it('names the month', () => {
    expect(monthLabel('2026-11-01')).toBe('November 2026');
    expect(monthLabel('2027-01-01')).toBe('January 2027');
  });
});

describe('dates and words', () => {
  it('financial year runs April to March', () => {
    expect(financialYear('2026-12-07')).toBe('26-27');
    expect(financialYear('2027-03-31')).toBe('26-27');
    expect(financialYear('2027-04-01')).toBe('27-28');
    expect(financialYear('2099-06-01')).toBe('99-00');
  });
  it('last count date on or before today', () => {
    expect(lastCountDate('2026-12-07', 7, 31)).toBe('2026-07-31');
    expect(lastCountDate('2026-07-30', 7, 31)).toBe('2025-07-31');
    expect(lastCountDate('2026-07-31', 7, 31)).toBe('2026-07-31');
  });
  it('rupees in Indian words', () => {
    expect(rupeesInWords(82763)).toBe('Eighty Two Thousand Seven Hundred Sixty Three');
    expect(rupeesInWords(1_23_45_678)).toBe(
      'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight',
    );
    expect(rupeesInWords(100)).toBe('One Hundred');
    expect(rupeesInWords(0)).toBe('Zero');
  });
});
