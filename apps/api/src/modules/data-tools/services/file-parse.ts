/**
 * Turns an uploaded import file into header + rows of strings. Reading and the safety checks
 * (signature, size, macros, zip bombs, no formulas run) are in `platform/sheets.ts`.
 */
import { IMPORT_LIMITS } from '@usms/shared';
import { AppError } from '../../../platform/errors/index.js';
import { MAX_SHEET_COLUMNS, readSheet } from '../../../platform/sheets.js';

export interface ParsedSheet {
  fileType: 'csv' | 'xlsx';
  headers: string[];
  /** `row` is the 1-based spreadsheet row (header = 1). */
  rows: Array<{ row: number; cells: string[] }>;
}

const bad = (detail: string) => new AppError('VALIDATION_ERROR', 400, detail);

function capRows(rows: ParsedSheet['rows']) {
  if (rows.length === 0) throw bad('The file has a header row but no students.');
  if (rows.length > IMPORT_LIMITS.maxRows) {
    throw bad(
      `The file has ${rows.length} rows; the limit is ${IMPORT_LIMITS.maxRows}. Split it into smaller files.`,
    );
  }
}

export async function parseSpreadsheet(fileName: string, buf: Buffer): Promise<ParsedSheet> {
  if (buf.length > IMPORT_LIMITS.maxBytes)
    throw new AppError('VALIDATION_ERROR', 400, 'The file is larger than 2 MB.');
  const grid = await readSheet(fileName, buf, {
    maxBytes: IMPORT_LIMITS.maxBytes,
    preferSheet: 'Students',
  });
  const [head, ...body] = grid.rows;
  if (grid.fileType === 'csv' && head!.cells.length > MAX_SHEET_COLUMNS)
    throw bad(`Too many columns (max ${MAX_SHEET_COLUMNS}).`);
  capRows(body);
  return { fileType: grid.fileType, headers: head!.cells, rows: body };
}
