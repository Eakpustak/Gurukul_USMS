/**
 * Turns an uploaded spreadsheet into header + rows of strings. The file is untrusted:
 * signature-checked, size/row capped, macros refused, zip-bomb guarded, formulas never run.
 */
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { IMPORT_LIMITS } from '@usms/shared';
import { AppError } from '../../../platform/errors/index.js';

export interface ParsedSheet {
  fileType: 'csv' | 'xlsx';
  headers: string[];
  /** `row` is the 1-based spreadsheet row (header = 1). */
  rows: Array<{ row: number; cells: string[] }>;
}

const bad = (detail: string) => new AppError('VALIDATION_ERROR', 400, detail);
const MAX_UNZIPPED = 60 * 1024 * 1024;
const MAX_COLUMNS = 60;

/** Sum of uncompressed sizes from the ZIP central directory (cheap zip-bomb check). */
function unzippedSize(buf: Buffer): number | null {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > buf.length) return null;
  const entries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    total += buf.readUInt32LE(p + 24);
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return total;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Excel cell → plain string. Formulas give their last computed value; nothing is evaluated. */
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof v === 'number') {
    // Phone numbers and IDs typed into number cells: avoid "9.87654E+09".
    return Number.isInteger(v) ? BigInt(v).toString() : String(v);
  }
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') {
    if ('result' in v) return cellText((v as { result?: ExcelJS.CellValue }).result ?? null);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String((v as { text: unknown }).text ?? '');
    if ('error' in v) return '';
  }
  return '';
}

function capRows(rows: ParsedSheet['rows']) {
  if (rows.length === 0) throw bad('The file has a header row but no students.');
  if (rows.length > IMPORT_LIMITS.maxRows) {
    throw bad(
      `The file has ${rows.length} rows; the limit is ${IMPORT_LIMITS.maxRows}. Split it into smaller files.`,
    );
  }
}

async function parseXlsx(buf: Buffer): Promise<ParsedSheet> {
  // Macro-enabled workbooks carry a VBA project; we don't accept them even if renamed.
  if (buf.includes('vbaProject.bin')) {
    throw bad('Macro-enabled workbooks are not accepted. Save it as a normal .xlsx file.');
  }
  const size = unzippedSize(buf);
  if (size === null) throw bad("This doesn't look like a valid Excel file.");
  if (size > MAX_UNZIPPED) throw bad('This Excel file is too large once opened.');

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw bad("This Excel file couldn't be read. Open it in Excel and save it again as .xlsx.");
  }
  const ws = wb.getWorksheet('Students') ?? wb.worksheets.find((w) => w.state === 'visible');
  if (!ws) throw bad('The workbook has no sheets.');

  const width = Math.min(ws.columnCount, MAX_COLUMNS);
  const read = (r: ExcelJS.Row) =>
    Array.from({ length: width }, (_, i) => cellText(r.getCell(i + 1).value).trim());
  const headers = read(ws.getRow(1));
  const rows: ParsedSheet['rows'] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const cells = read(r);
    if (cells.some(Boolean)) rows.push({ row: n, cells });
  });
  capRows(rows);
  return { fileType: 'xlsx', headers, rows };
}

function parseCsv(buf: Buffer): ParsedSheet {
  if (buf.includes(0)) throw bad("This doesn't look like a text CSV file.");
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    // Excel on Windows often saves "CSV" in the legacy ANSI code page.
    text = new TextDecoder('windows-1252').decode(buf);
  }
  text = text.replace(/^\uFEFF/, '');
  const out = Papa.parse<string[]>(text, { skipEmptyLines: false });
  if (out.errors.some((e) => e.type === 'Quotes')) {
    throw bad('The CSV has an unclosed quote. Open it in Excel and save it again.');
  }
  const [head, ...body] = out.data;
  if (!head) throw bad('The file is empty.');
  if (head.length > MAX_COLUMNS) throw bad(`Too many columns (max ${MAX_COLUMNS}).`);
  const rows = body
    .map((cells, i) => ({ row: i + 2, cells: cells.map((c) => c.trim()) }))
    .filter((r) => r.cells.some(Boolean));
  capRows(rows);
  return { fileType: 'csv', headers: head.map((h) => h.trim()), rows };
}

export async function parseSpreadsheet(fileName: string, buf: Buffer): Promise<ParsedSheet> {
  if (buf.length === 0) throw bad('The file is empty.');
  if (buf.length > IMPORT_LIMITS.maxBytes) throw bad('The file is larger than 2 MB.');
  const name = fileName.toLowerCase();
  const isZip = buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  if (/\.(xlsm|xltm|xlsb)$/.test(name)) {
    throw bad('Macro-enabled workbooks are not accepted. Save it as .xlsx.');
  }
  if (name.endsWith('.xls') || buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw bad(
      'Old .xls files are not supported. In Excel choose Save As → Excel Workbook (.xlsx).',
    );
  }
  if (name.endsWith('.xlsx')) {
    if (!isZip) throw bad("This file is named .xlsx but isn't an Excel workbook.");
    return parseXlsx(buf);
  }
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    if (isZip) throw bad('This looks like an Excel file; name it .xlsx.');
    return parseCsv(buf);
  }
  throw bad('Upload an .xlsx or .csv file.');
}
