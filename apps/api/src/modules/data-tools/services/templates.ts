import ExcelJS from 'exceljs';
import type { TemplateColumn } from '@usms/shared';

export function templateCsv(columns: readonly TemplateColumn[]): Buffer {
  // BOM so Excel opens it as UTF-8 (names in Hindi/Odia survive).
  return Buffer.from(`\uFEFF${columns.map((c) => c.header).join(',')}\r\n`, 'utf8');
}

export async function templateXlsx(opts: {
  sheetName: string;
  title: string;
  version: string;
  columns: readonly TemplateColumn[];
  matchedBy: string;
  extra?: Array<{ heading: string; rows: string[][] }>;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'EakPustak Gurukul';
  wb.title = opts.version;

  const ws = wb.addWorksheet(opts.sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = opts.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.max(12, c.header.length + 4),
    style: c.text ? { numFmt: '@' } : {},
  }));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
  opts.columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    if (c.required) cell.font = { bold: true, color: { argb: 'FF0059B8' } };
    cell.note = `${c.required ? 'Required. ' : 'Optional. '}${c.help}`.trim();
    if (c.options) {
      const col = ws.getColumn(i + 1).letter;
      // One range rule (first 2,000 rows = the import limit) keeps the file small.
      (
        ws as unknown as {
          dataValidations: { add: (range: string, v: ExcelJS.DataValidation) => void };
        }
      ).dataValidations.add(`${col}2:${col}2001`, {
        type: 'list',
        allowBlank: true,
        formulae: [`"${c.options.join(',')}"`],
      });
    }
  });

  const info = wb.addWorksheet('Read me');
  info.columns = [{ width: 24 }, { width: 12 }, { width: 80 }];
  const add = (cells: string[], bold = false) => {
    const row = info.addRow(cells);
    if (bold) row.font = { bold: true };
    return row;
  };
  add([opts.title], true).font = { bold: true, size: 14 };
  add([`Template ${opts.version}. Fill the "${opts.sheetName}" sheet: one per row.`]);
  add([
    'Blue headers are required. Keep the header row as it is. Dates are day first: DD-MM-YYYY.',
  ]);
  add([
    `Records already present (same ${opts.matchedBy}) are skipped or reported, never overwritten.`,
  ]);
  add([]);
  add(['Column', 'Required', 'How to fill'], true);
  for (const c of opts.columns) add([c.header, c.required ? 'Yes' : '', c.help]);
  for (const section of opts.extra ?? []) {
    add([]);
    add([section.heading], true);
    for (const r of section.rows) add(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
