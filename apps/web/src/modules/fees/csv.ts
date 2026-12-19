import { saveBlob } from '../../lib/documents';

/** A cell for CSV: quoted, and never read as a formula by spreadsheet apps. */
const cell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Paise → "1500.50" for spreadsheets (no float maths). Negatives keep their sign. */
export const rupees = (paise: number) => {
  const abs = Math.abs(paise);
  return `${paise < 0 ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
};

/** Downloads rows as a UTF-8 CSV (with BOM so Excel reads Hindi/Odia names). */
export function downloadCsv(
  name: string,
  head: string[],
  rows: Array<Array<string | number | null>>,
) {
  const csv = [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  void saveBlob(
    new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
    name.replace(/[^\w.-]+/g, '-'),
  );
}
