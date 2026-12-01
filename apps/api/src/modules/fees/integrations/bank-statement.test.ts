import { describe, expect, it } from 'vitest';
import { mentions, parseBankAmount, parseBankDate, readStatement } from './bank-statement.js';

const grid = (lines: string[][]) => lines.map((cells, i) => ({ row: i + 1, cells }));

describe('bank statements', () => {
  it('reads Indian bank dates and amounts', () => {
    expect(parseBankDate('05/04/2026')).toBe('2026-04-05');
    expect(parseBankDate('05-04-26')).toBe('2026-04-05');
    expect(parseBankDate('5 Apr 2026')).toBe('2026-04-05');
    expect(parseBankDate('05-APR-2026')).toBe('2026-04-05');
    expect(parseBankDate('2026-04-05')).toBe('2026-04-05');
    expect(parseBankDate('31/02/2026')).toBeNull();
    expect(parseBankDate('Opening Balance')).toBeNull();
    expect(parseBankAmount('1,25,000.50')).toBe(12_500_050);
    expect(parseBankAmount('500.00 Cr')).toBe(50_000);
    expect(parseBankAmount('')).toBeNull();
    expect(parseBankAmount('0.00')).toBeNull();
  });

  it('finds the header below account details and keeps only credits', () => {
    const r = readStatement(
      grid([
        ['Account Name', 'EakPustak School'],
        ['Account No', 'XXXX1234'],
        [],
        [
          'Txn Date',
          'Value Date',
          'Description',
          'Ref No./Cheque No.',
          'Debit',
          'Credit',
          'Balance',
        ],
        ['01/04/2026', '01/04/2026', 'Opening Balance', '', '', '', '10,000.00'],
        [
          '02/04/2026',
          '02/04/2026',
          'UPI/412345678901/Asha fees',
          '412345678901',
          '',
          '6,000.00',
          '16,000.00',
        ],
        ['03/04/2026', '03/04/2026', 'ATM WDL', '', '2,000.00', '', '14,000.00'],
        ['04/04/2026', '04/04/2026', 'BY CASH DEPOSIT SLIP 778', '', '', '12,500.00', '26,500.00'],
        ['', '', '** End of statement **', '', '', '', ''],
      ]),
    );
    expect(r.credits).toEqual([
      {
        row: 6,
        date: '2026-04-02',
        amountPaise: 600_000,
        narration: 'UPI/412345678901/Asha fees',
        reference: '412345678901',
      },
      {
        row: 8,
        date: '2026-04-04',
        amountPaise: 1_250_000,
        narration: 'BY CASH DEPOSIT SLIP 778',
        reference: '',
      },
    ]);
    expect(r.skipped).toBe(3);
  });

  it('handles one Amount column with Dr/Cr', () => {
    const r = readStatement(
      grid([
        ['Date', 'Narration', 'Amount', 'Dr/Cr'],
        ['2026-04-02', 'NEFT-UTR SBIN0001 PARENT', '4500', 'CR'],
        ['2026-04-03', 'CHARGES', '50', 'DR'],
      ]),
    );
    expect(r.credits.map((c) => c.amountPaise)).toEqual([450_000]);
  });

  it('refuses a file without the columns', () => {
    expect(() => readStatement(grid([['Name', 'Class']]))).toThrow(/Date and Credit/);
  });

  it('matches references ignoring spacing and case', () => {
    const line = { narration: 'UPI/4123 4567 8901/ASHA', reference: '' };
    expect(mentions(line, '412345678901')).toBe(true);
    expect(mentions(line, '12345')).toBe(false);
    expect(mentions({ narration: 'CHQ DEP 000123 SBI', reference: '' }, '000123')).toBe(true);
  });
});
