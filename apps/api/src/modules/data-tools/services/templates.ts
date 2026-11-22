import ExcelJS from 'exceljs';
import { STUDENT_COLUMNS, STUDENT_TEMPLATE_VERSION } from '@usms/shared';

/** Columns Excel must keep as text (leading zeros, long digit strings, no 9.8E+09). */
const TEXT_COLUMNS = new Set([
  'admission_no',
  'roll_no',
  'aadhaar_last4',
  'apaar_id',
  'udise_pen',
  'guardian_phone',
  'guardian2_phone',
  'section',
  'class',
]);
const LISTS: Record<string, string[]> = {
  gender: ['Male', 'Female', 'Other'],
  stream: ['Science', 'Commerce', 'Arts'],
  category: ['General', 'OBC', 'SC', 'ST', 'EWS'],
  blood_group: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  guardian_relation: ['Father', 'Mother', 'Guardian', 'Grandparent', 'Other'],
  guardian2_relation: ['Father', 'Mother', 'Guardian', 'Grandparent', 'Other'],
};

export function studentTemplateCsv(): Buffer {
  // BOM so Excel opens it as UTF-8 (names in Hindi/Odia survive).
  return Buffer.from(`\uFEFF${STUDENT_COLUMNS.map((c) => c.header).join(',')}\r\n`, 'utf8');
}

export async function studentTemplateXlsx(opts: {
  schoolName: string;
  yearLabel: string | null;
  classes: Array<{ label: string; sections: string[] }>;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'EakPustak Gurukul';
  wb.title = STUDENT_TEMPLATE_VERSION;

  const ws = wb.addWorksheet('Students', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = STUDENT_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.max(12, c.header.length + 4),
    style: TEXT_COLUMNS.has(c.key) ? { numFmt: '@' } : {},
  }));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
  STUDENT_COLUMNS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    if (c.required) cell.font = { bold: true, color: { argb: 'FF0059B8' } };
    cell.note = `${c.required ? 'Required. ' : 'Optional. '}${c.help}`.trim();
  });
  // Drop-downs for the first 2,000 rows (the import limit).
  STUDENT_COLUMNS.forEach((c, i) => {
    const list = LISTS[c.key];
    if (!list) return;
    const col = ws.getColumn(i + 1).letter;
    // One range rule instead of 2,000 per-cell rules keeps the file small.
    (
      ws as unknown as {
        dataValidations: { add: (range: string, v: ExcelJS.DataValidation) => void };
      }
    ).dataValidations.add(`${col}2:${col}2001`, {
      type: 'list',
      allowBlank: true,
      formulae: [`"${list.join(',')}"`],
    });
  });

  const info = wb.addWorksheet('Read me');
  info.columns = [{ width: 24 }, { width: 12 }, { width: 80 }];
  const add = (cells: string[], bold = false) => {
    const row = info.addRow(cells);
    if (bold) row.font = { bold: true };
    return row;
  };
  add([`Student import for ${opts.schoolName}`], true).font = { bold: true, size: 14 };
  add([`Template ${STUDENT_TEMPLATE_VERSION}. Fill the "Students" sheet: one student per row.`]);
  add([
    'Blue headers are required. Keep the header row as it is. Dates are day first: DD-MM-YYYY.',
  ]);
  add([
    'Students already in the register (same Admission No) are skipped or reported, never overwritten.',
  ]);
  add([]);
  add(['Column', 'Required', 'How to fill'], true);
  for (const c of STUDENT_COLUMNS) add([c.header, c.required ? 'Yes' : '', c.help]);
  add([]);
  add([`Classes set up for ${opts.yearLabel ?? 'the current year'}`], true);
  if (!opts.classes.length) add(['No classes yet. Set them up on the Classes page first.']);
  for (const c of opts.classes)
    add([c.label, '', c.sections.length ? `Sections: ${c.sections.join(', ')}` : 'No sections']);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
