import { AppError } from '../../../platform/errors/index.js';

/** One credit (money in) from a bank statement. */
export interface StatementCredit {
  row: number;
  /** YYYY-MM-DD. */
  date: string;
  amountPaise: number;
  narration: string;
  reference: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Bank date formats: 2026-04-05, 05/04/2026, 05-04-26, 05-Apr-2026, 05 Apr 2026, 5.4.2026. */
export function parseBankDate(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(t);
  if (m) return valid(year(m[3]!), +m[2]!, +m[1]!);
  m = /^(\d{1,2})[\s\-/]([A-Za-z]{3})[A-Za-z]*[\s\-/,]+(\d{2}|\d{4})\b/.exec(t);
  if (m) {
    const mon = MONTHS.indexOf(m[2]!.toLowerCase()) + 1;
    return mon ? valid(year(m[3]!), mon, +m[1]!) : null;
  }
  return null;
}
const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
function valid(y: number, mo: number, d: number) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
    return null;
  return dt.toISOString().slice(0, 10);
}

/** "1,25,000.50", "₹ 500", "500.00 Cr" → paise; null if not a positive amount. */
export function parseBankAmount(s: string): number | null {
  const t = s.replace(/[₹,\s]/g, '').replace(/(cr|dr)\.?$/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  const paise = Number(r) * 100 + Number(p.padEnd(2, '0'));
  return paise > 0 ? paise : null;
}

type Col = 'date' | 'credit' | 'debit' | 'amount' | 'type' | 'narration' | 'reference';
const HEADERS: Record<Col, string[]> = {
  date: ['txndate', 'transactiondate', 'valuedate', 'date', 'trandate', 'postingdate'],
  credit: [
    'credit',
    'deposit',
    'deposits',
    'creditamount',
    'cramount',
    'depositamt',
    'credits',
    'depositamount',
  ],
  debit: [
    'debit',
    'withdrawal',
    'withdrawals',
    'debitamount',
    'dramount',
    'withdrawalamt',
    'debits',
  ],
  amount: ['amount', 'transactionamount', 'txnamount', 'amountinr', 'amountrs'],
  type: ['drcr', 'crdr', 'type', 'transactiontype', 'drcrindicator'],
  narration: [
    'narration',
    'description',
    'particulars',
    'remarks',
    'details',
    'transactiondetails',
    'transactionremarks',
  ],
  reference: [
    'chqrefno',
    'refno',
    'reference',
    'referenceno',
    'chequeno',
    'chqno',
    'utr',
    'utrno',
    'chqrefnumber',
    'refchqno',
    'instrumentno',
  ],
};

function findColumns(cells: string[]) {
  const at: Partial<Record<Col, number>> = {};
  cells.forEach((c, i) => {
    const n = norm(c);
    if (!n) return;
    for (const col of Object.keys(HEADERS) as Col[])
      if (at[col] === undefined && HEADERS[col].includes(n)) at[col] = i;
  });
  // Bank-specific spellings ("Ref No./Cheque No.", "Chq / Ref Number"): match by keyword.
  if (at.reference === undefined) {
    const i = cells.findIndex(
      (c, k) => k !== at.date && /ref|chq|cheque|utr|instrument/.test(norm(c)),
    );
    if (i >= 0) at.reference = i;
  }
  // "Value Date" and "Txn Date" both present: prefer the transaction date (first match wins).
  return at;
}

/**
 * Finds the header row (banks put account details above it), then reads every credit. Debits,
 * opening/closing balance rows and footers are skipped. Works for Credit/Debit columns or one
 * Amount column with a Dr/Cr column.
 */
export function readStatement(rows: Array<{ row: number; cells: string[] }>): {
  credits: StatementCredit[];
  skipped: number;
} {
  let header: { index: number; at: Partial<Record<Col, number>> } | null = null;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const at = findColumns(rows[i]!.cells);
    if (at.date !== undefined && (at.credit !== undefined || at.amount !== undefined)) {
      header = { index: i, at };
      break;
    }
  }
  if (!header)
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      "Couldn't find the statement's Date and Credit (or Amount) columns. Upload the bank's own CSV or Excel export.",
    );
  const { at } = header;
  const credits: StatementCredit[] = [];
  let skipped = 0;
  for (const r of rows.slice(header.index + 1)) {
    const cell = (c: Col) => (at[c] === undefined ? '' : (r.cells[at[c]!] ?? '').trim());
    const date = parseBankDate(cell('date'));
    if (!date) {
      skipped++;
      continue;
    }
    let amountPaise: number | null;
    if (at.credit !== undefined) amountPaise = parseBankAmount(cell('credit'));
    else {
      const raw = cell('amount');
      const kind = (cell('type') || (/(cr|dr)\.?$/i.exec(raw)?.[1] ?? '')).toLowerCase();
      amountPaise = kind.startsWith('cr') ? parseBankAmount(raw) : null;
    }
    if (!amountPaise) {
      skipped++;
      continue;
    }
    credits.push({
      row: r.row,
      date,
      amountPaise,
      narration: cell('narration').replace(/\s+/g, ' ').slice(0, 300),
      reference: cell('reference').replace(/\s+/g, ' ').slice(0, 60),
    });
  }
  return { credits, skipped };
}

/** Upper-case letters and digits only (for comparing references). */
export const refKey = (s: string | null | undefined) =>
  (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A receipt's reference appears in a statement line (at least 6 characters, ignoring spacing). */
export function mentions(line: { narration: string; reference: string }, reference: string | null) {
  const key = refKey(reference);
  if (key.length < 6) return false;
  return refKey(`${line.reference} ${line.narration}`).includes(key);
}
